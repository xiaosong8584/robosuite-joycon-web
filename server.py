"""
WebSocket 服务器用于接收浏览器端的 Joycon 控制数据并转发给 Robosuite
支持单手柄和双手柄控制模式
"""

import asyncio
import json
import numpy as np
import argparse
from typing import Optional, Dict, List
import websockets

# Robosuite imports
import robosuite as suite
from robosuite import load_composite_controller_config
from robosuite.controllers.composite.composite_controller import WholeBody
from robosuite.wrappers import VisualizationWrapper


class JoyconWebController:
    """将网页 Gamepad API 数据转换为 Robosuite 控制命令"""
    
    def __init__(
        self,
        env,
        device="right",  # "right" or "left"
        offset_position_m=None,
        offset_euler_rad=None,
        active_robo=0,
    ):
        if offset_position_m is None:
            offset_position_m = [-0.100, 0.000, 1.000]
        if offset_euler_rad is None:
            offset_euler_rad = [0.00, 0.00, 0.00]
            
        self.env = env
        self.device = device
        self.offset_position_m = np.array(offset_position_m)
        self.offset_euler_rad = np.array(offset_euler_rad)
        self.active_robo = active_robo
        self.active_robot = active_robo
        
        # 从 Device 类复制的属性
        self.all_robot_arms = [robot.arms for robot in self.env.robots]
        self.num_robots = len(self.all_robot_arms)
        
        # 初始化状态
        self.init_pos = np.array(offset_position_m)
        self.pos = np.array(offset_position_m)
        self.last_pos = np.array(offset_position_m)
        
        self.init_rotation = np.eye(3)
        self.rotation = np.eye(3)
        self.raw_rotation = np.array([0.0, 0.0, 0.0])
        self.last_rotation = np.array([0.0, 0.0, 0.0])
        self.raw_drotation = np.array([0.0, 0.0, 0.0])
        
        self.dpos = np.zeros(3)  # 位置增量
        self.grasp_state = False
        self._reset_state = 0
        self._enabled = False
        self.prev_buttons = np.zeros(20)
        self.button_control = 0

        # Device 类的状态
        self.grasp_states = [[False] * len(self.all_robot_arms[i]) for i in range(self.num_robots)]
        self.active_arm_indices = [0] * len(self.all_robot_arms)
        self.base_modes = [False] * len(self.all_robot_arms)
        self._prev_target = {arm: None for arm in self.all_robot_arms[self.active_robot]}
        
    @property
    def active_arm(self):
        return self.all_robot_arms[self.active_robot][self.active_arm_index]

    @property
    def grasp(self):
        return self.grasp_states[self.active_robot][self.active_arm_index]

    @property
    def active_arm_index(self):
        return self.active_arm_indices[self.active_robot]

    @property
    def base_mode(self):
        return self.base_modes[self.active_robot]

    @active_arm_index.setter
    def active_arm_index(self, value):
        self.active_arm_indices[self.active_robot] = value
        
    def start_control(self):
        """开始控制"""
        self._reset_state = 0
        self._enabled = True
        
    def update_from_gamepad(self, gamepad_data: Dict):
        """
        从网页 Gamepad API 数据更新控制器状态
        
        gamepad_data 格式:
        {
            "axes": [x, y, z, ...],  # 摇杆轴数据
            "buttons": [0.0, 1.0, ...],  # 按钮状态
            "timestamp": 12345.67
        }
        """
        axes = np.array(gamepad_data.get("axes", []), dtype=float)
        buttons_raw = np.array(gamepad_data.get("buttons", []), dtype=float)
        if buttons_raw.size < self.prev_buttons.size:
            buttons = np.zeros_like(self.prev_buttons)
            buttons[: buttons_raw.size] = buttons_raw
        else:
            buttons = buttons_raw[: self.prev_buttons.size]

        def btn_pressed(index: int) -> bool:
            return index < buttons.size and buttons[index] > 0.5

        def btn_just_pressed(index: int) -> bool:
            return btn_pressed(index) and (
                index >= self.prev_buttons.size or self.prev_buttons[index] <= 0.5
            )

        # 从摇杆数据计算位置增量 (不是累积位置)
        # 左摇杆: axes[0] = X, axes[1] = Y
        dx = -axes[0] if axes.size > 0 else 0.0  # 左右
        dy = -axes[1] if axes.size > 1 else 0.0  # 前后

        # Z 轴移动使用肩键
        dz = 0.0
        # 触发器 (R2 / L2) 支持模拟量
        if buttons.size > 7:
            dz += max(0.0, buttons[7]) * 0.5  # R2 上升
            dz -= max(0.0, buttons[6]) * 0.5  # L2 下降

        # 右手柄 R 键 (button 5) 或左手柄 L 键 (button 4) 控制上升
        shoulder_up_btn = 5 if self.device == "right" else 4
        if btn_pressed(shoulder_up_btn):
            dz += 0.6

        # 摇杆按压 (button 11 或 10) 控制下降
        stick_btn = 11 if self.device == "right" else 10
        if btn_pressed(stick_btn):
            dz -= 0.6

        # X (2) / B (1) 微调 X 轴
        if btn_pressed(2):
            dx += 0.6
        if btn_pressed(1):
            dx -= 0.6

        # 保存位置增量 (用于 delta 控制)
        self.dpos = np.array([dx, dy, dz])

        orientation = gamepad_data.get("orientation")
        imu_active = False
        orientation_array = None

        raw_orientation = gamepad_data.get("orientation")
        imu_active = False
        orientation_array = None

        if raw_orientation is not None:
            try:
                orientation_array = np.deg2rad(np.asarray(raw_orientation, dtype=np.float64).reshape(-1))
                if orientation_array.shape[0] == 3:
                    orientation_array = np.ascontiguousarray(orientation_array, dtype=np.float64)
                    imu_active = True
                else:
                    orientation_array = None
            except (TypeError, ValueError):
                orientation_array = None
                imu_active = False

        if not imu_active:
            dyaw = 0.0
            dpitch = 0.0
            droll = 0.0

            if axes.size > 3:
                dyaw = -axes[2]
                dpitch = -axes[3]

            if btn_pressed(19):
                droll += 1.0 if self.device == "right" else -1.0
            if btn_pressed(18):
                droll -= 1.0 if self.device == "right" else 1.0

            self.raw_drotation = np.asarray([droll, dpitch, dyaw], dtype=np.float64)
            self.raw_rotation = self.raw_rotation + self.raw_drotation * 0.02
            self.last_rotation = np.array(self.raw_rotation, dtype=np.float64)
        else:
            if orientation_array is None:
                orientation_array = np.asarray(self.raw_rotation, dtype=np.float64)
            orientation_array = np.ascontiguousarray(orientation_array, dtype=np.float64)
            self.raw_rotation = orientation_array
            delta_orientation = orientation_array - self.last_rotation
            delta_orientation = np.arctan2(np.sin(delta_orientation), np.cos(delta_orientation))
            self.raw_drotation = np.ascontiguousarray(delta_orientation, dtype=np.float64)
            self.last_rotation = orientation_array

        from scipy.spatial.transform import Rotation as R
        r = R.from_euler('xyz', self.raw_rotation, degrees=False)
        self.rotation = r.as_matrix()
        
        # 抓取器控制 (使用 A/B 按钮)
        active_arm_idx = self.active_arm_index
        # ZR / ZL 按钮切换抓取器 (上升/下降按钮保持原逻辑)
        if self.device == "right":
            toggle_btn = 7  # ZR
        else:
            toggle_btn = 6  # ZL
        if btn_just_pressed(toggle_btn):
            current = self.grasp_states[self.active_robot][active_arm_idx]
            self.grasp_states[self.active_robot][active_arm_idx] = not current

        # A / Y 辅助信号 (保留接口)
        self.button_control = 0
        if btn_pressed(0):  # A 按钮
            self.button_control = 1
        elif btn_pressed(3):  # Y 按钮
            self.button_control = -1

        # Home 键回中姿态
        home_idx = 16
        if btn_just_pressed(home_idx):
            self.raw_rotation = np.zeros(3)
            self.rotation = np.eye(3)
            self.last_rotation = np.zeros(3)

        # 重置控制 (+ 键)
        plus_idx = 9
        if btn_just_pressed(plus_idx):
            self._reset_state = 1

        # 更新上一帧按钮状态
        self.prev_buttons = buttons.copy()
            
    def get_controller_state(self) -> Dict:
        """
        获取当前控制器状态
        
        返回格式与 JoyConController 相同
        """
        return dict(
            dpos=self.dpos.copy() if hasattr(self, 'dpos') else np.zeros(3),
            rotation=self.rotation.copy(),
            raw_drotation=self.raw_drotation.copy(),
            grasp=self.grasp,
            reset=self._reset_state,
            base_mode=self.base_mode,
        )
    
    def _postprocess_device_outputs(self, dpos, drotation):
        """缩放设备输出"""
        drotation = drotation * 10
        dpos = dpos * 125

        dpos = np.clip(dpos, -1, 1)
        drotation = np.clip(drotation, -1, 1)

        return dpos, drotation
    
    def get_arm_action(self, robot, arm, norm_delta, goal_update_mode="target"):
        """从 Device 类复制的 get_arm_action 方法"""
        import robosuite.utils.transform_utils as T
        from robosuite.controllers.parts.arm.osc import OperationalSpaceController
        
        assert np.all(norm_delta <= 1.0) and np.all(norm_delta >= -1.0)
        assert goal_update_mode in ["achieved", "target"]

        if isinstance(robot.part_controllers[arm], OperationalSpaceController):
            arm_controller = robot.part_controllers[arm]
            delta_action = arm_controller.scale_action(norm_delta.copy().astype(np.float64))
            delta_action = np.asarray(delta_action, dtype=np.float64)
            abs_action = arm_controller.delta_to_abs_action(delta_action, goal_update_mode=None)
            return {
                "delta": norm_delta,
                "abs": abs_action,
            }
        elif robot.composite_controller_config["type"] in ["WHOLE_BODY_MINK_IK"]:
            ref_frame = self.env.robots[0].composite_controller.composite_controller_specific_config.get(
                "ik_input_ref_frame", "world"
            )

            delta_action = norm_delta.copy()
            delta_action[0:3] *= 0.05
            delta_action[3:6] *= 0.15

            if goal_update_mode == "achieved" or self._prev_target[arm] is None:
                site_name = f"gripper0_{arm}_grip_site"
                pos = self.env.sim.data.get_site_xpos(site_name).copy()
                ori = self.env.sim.data.get_site_xmat(site_name).copy()
                if ref_frame == "base":
                    pose_in_world = np.eye(4)
                    pose_in_world[:3, 3] = pos
                    pose_in_world[:3, :3] = ori
                    pose_in_base = self.env.robots[0].composite_controller.joint_action_policy.transform_pose(
                        src_frame_pose=pose_in_world,
                        src_frame="world",
                        dst_frame=ref_frame,
                    )
                    pos, ori = pose_in_base[:3, 3], pose_in_base[:3, :3]
            else:
                pos = self._prev_target[arm][0:3].copy()
                ori = T.quat2mat(T.axisangle2quat(self._prev_target[arm][3:6].copy()))

            new_pos = pos + delta_action[0:3]
            delta_ori = T.quat2mat(T.axisangle2quat(delta_action[3:6]))
            new_ori = np.dot(delta_ori, ori)
            new_axisangle = T.quat2axisangle(T.mat2quat(new_ori))

            abs_action = np.concatenate([new_pos, new_axisangle])
            self._prev_target[arm] = abs_action.copy()

            return {
                "delta": delta_action,
                "abs": abs_action,
            }
        elif robot.composite_controller_config["type"] in ["WHOLE_BODY_IK"]:
            if goal_update_mode == "achieved" or self._prev_target[arm] is None:
                site_name = f"gripper0_{arm}_grip_site"
                pos = self.env.sim.data.get_site_xpos(site_name).copy()
                ori = self.env.sim.data.get_site_xmat(site_name).copy()
            else:
                pos = self._prev_target[arm][0:3].copy()
                ori = T.quat2mat(T.axisangle2quat(self._prev_target[arm][3:6].copy()))

            delta_action = norm_delta.copy()
            delta_action[0:3] *= 0.05
            delta_action[3:6] *= 0.15

            new_pos = pos + delta_action[0:3]
            delta_ori = T.quat2mat(T.axisangle2quat(delta_action[3:6]))
            new_ori = np.dot(delta_ori, ori)
            new_axisangle = T.quat2axisangle(T.mat2quat(new_ori))

            abs_action = np.concatenate([new_pos, new_axisangle])
            self._prev_target[arm] = abs_action.copy()

            return {
                "delta": delta_action,
                "abs": abs_action,
            }
        else:
            raise NotImplementedError
    
    def input2action(self, mirror_actions=False):
        """
        从 Device 类复制的 input2action 方法
        将控制器输入转换为机器人动作
        """
        robot = self.env.robots[self.active_robot]
        active_arm = self.active_arm

        state = self.get_controller_state()
        dpos, rotation, raw_drotation, grasp, reset = (
            state["dpos"],
            state["rotation"],
            state["raw_drotation"],
            state["grasp"],
            state["reset"],
        )

        if mirror_actions:
            dpos[0] *= -1
            dpos[1] *= -1
            raw_drotation[0] *= -1
            raw_drotation[1] *= -1

        # 如果重置，返回 None
        if reset:
            return None

        # 获取控制器引用
        controller = robot.part_controllers[active_arm]
        gripper_dof = robot.gripper[active_arm].dof

        # 处理原始设备输入
        drotation = raw_drotation[[1, 0, 2]]
        # Flip z
        drotation[2] = -drotation[2]
        # 缩放
        dpos, drotation = self._postprocess_device_outputs(dpos, drotation)
        # map False to -1 (open) and True to 1 (closed)
        grasp = 1 if grasp else -1

        ac_dict = {}
        # 填充所有手臂的动作
        for arm in robot.arms:
            arm_action = self.get_arm_action(
                robot,
                arm,
                norm_delta=np.zeros(6),
            )
            ac_dict[f"{arm}_abs"] = arm_action["abs"]
            ac_dict[f"{arm}_delta"] = arm_action["delta"]
            ac_dict[f"{arm}_gripper"] = np.zeros(robot.gripper[arm].dof)

        if robot.is_mobile:
            base_mode = bool(state["base_mode"])
            if base_mode is True:
                arm_norm_delta = np.zeros(6)
                base_ac = np.array([dpos[0], dpos[1], drotation[2]])
                torso_ac = np.array([dpos[2]])
            else:
                arm_norm_delta = np.concatenate([dpos, drotation])
                base_ac = np.zeros(3)
                torso_ac = np.zeros(1)

            ac_dict["base"] = base_ac
            ac_dict["base_mode"] = np.array([1 if base_mode is True else -1])
        else:
            arm_norm_delta = np.concatenate([dpos, drotation])

        arm_norm_delta = np.asarray(arm_norm_delta, dtype=np.float64)

        # 填充活动手臂和抓取器的动作
        arm_action = self.get_arm_action(
            robot,
            active_arm,
            norm_delta=arm_norm_delta,
        )
        ac_dict[f"{active_arm}_abs"] = arm_action["abs"]
        ac_dict[f"{active_arm}_delta"] = arm_action["delta"]
        ac_dict[f"{active_arm}_gripper"] = np.array([grasp] * gripper_dof)

        # clip actions between -1 and 1
        for (k, v) in ac_dict.items():
            if "abs" not in k:
                ac_dict[k] = np.clip(v, -1, 1)

        return ac_dict


class RobosuiteJoyconServer:
    """Robosuite Joycon WebSocket 服务器"""
    
    def __init__(
        self,
        environment: str = "Lift",
        robots: List[str] = None,
        config: str = "default",
        controller: Optional[str] = None,
        num_joycons: int = 1,
        host: str = "0.0.0.0",
        port: int = 8765,
    ):
        if robots is None:
            robots = ["Panda"]
            
        self.environment = environment
        self.robots = robots
        self.config = config
        self.controller = controller
        self.num_joycons = num_joycons
        self.host = host
        self.port = port
        
        self.env = None
        self.devices = []
        self.websockets_clients = set()
        self.gamepad_data = [{} for _ in range(num_joycons)]
        
        # 初始化 robosuite 环境
        self._init_robosuite()
        
    def _init_robosuite(self):
        """初始化 Robosuite 环境"""
        # 获取控制器配置
        controller_config = load_composite_controller_config(
            controller=self.controller,
            robot=self.robots[0],
        )
        
        # 如果使用 joycon，设置为绝对位置控制
        if "body_parts" in controller_config and "right" in controller_config["body_parts"]:
            controller_config["body_parts"]["right"]["input_type"] = "absolute"
            controller_config["body_parts"]["right"]["input_ref_frame"] = "world"
        
        # 创建环境配置
        env_config = {
            "env_name": self.environment,
            "robots": self.robots,
            "controller_configs": controller_config,
        }
        
        # 检查是否是双臂环境
        if "TwoArm" in self.environment:
            env_config["env_configuration"] = self.config
        
        # 创建环境
        self.env = suite.make(
            **env_config,
            has_renderer=True,
            has_offscreen_renderer=False,
            render_camera="agentview",
            ignore_done=True,
            use_camera_obs=False,
            reward_shaping=True,
            control_freq=20,
            hard_reset=False,
        )
        
        # 包装环境
        self.env = VisualizationWrapper(self.env, indicator_configs=None)
        
        # 初始化控制器
        offset_positions = [
            [-0.100, 0.000, 1.000],  # 右手柄
            [0.100, 0.000, 1.000],   # 左手柄 (如果有)
        ]
        
        device_names = ['right', 'left'] if self.num_joycons > 1 else ['right']
        
        for idx in range(self.num_joycons):
            device = JoyconWebController(
                env=self.env,
                device=device_names[idx],
                offset_position_m=offset_positions[idx],
                active_robo=idx
            )
            self.devices.append(device)
            
        print(f"Robosuite 环境已初始化: {self.environment}")
        print(f"机器人: {self.robots}")
        print(f"手柄数量: {self.num_joycons}")
        
    async def handle_client(self, websocket):
        """处理客户端连接"""
        self.websockets_clients.add(websocket)
        print(f"新客户端连接: {websocket.remote_address}")
        
        try:
            async for message in websocket:
                try:
                    data = json.loads(message)
                    
                    # 处理不同类型的消息
                    if data.get("type") == "gamepad_update":
                        # 更新手柄数据
                        gamepad_index = data.get("index", 0)
                        if 0 <= gamepad_index < self.num_joycons:
                            self.gamepad_data[gamepad_index] = data.get("data", {})
                            
                    elif data.get("type") == "request_state":
                        # 客户端请求当前状态
                        state = {
                            "type": "state_update",
                            "environment": self.environment,
                            "num_joycons": self.num_joycons,
                            "connected": True
                        }
                        await websocket.send(json.dumps(state))
                        
                except json.JSONDecodeError:
                    print(f"无效的 JSON 数据: {message}")
                except Exception as e:
                    print(f"处理消息时出错: {e}")
                    
        except websockets.exceptions.ConnectionClosed:
            print(f"客户端断开连接: {websocket.remote_address}")
        finally:
            self.websockets_clients.discard(websocket)
            
    async def broadcast_state(self, state: Dict):
        """向所有客户端广播状态"""
        if self.websockets_clients:
            message = json.dumps(state)
            await asyncio.gather(
                *[client.send(message) for client in self.websockets_clients],
                return_exceptions=True
            )
            
    async def simulation_loop(self):
        """仿真主循环"""
        print("仿真循环启动")
        
        while True:
            # 重置环境
            obs = self.env.reset()
            self.env.render()
            
            # 初始化设备控制
            for device in self.devices:
                device.start_control()
            
            # 初始化抓取器状态
            all_prev_gripper_actions = [
                {
                    f"{robot_arm}_gripper": np.repeat([0], robot.gripper[robot_arm].dof)
                    for robot_arm in robot.arms
                    if robot.gripper[robot_arm].dof > 0
                }
                for robot in self.env.robots
            ]
            
            # 内部控制循环
            while True:
                loop_start = asyncio.get_event_loop().time()
                
                # 更新设备状态
                for idx, device in enumerate(self.devices):
                    if self.gamepad_data[idx]:
                        device.update_from_gamepad(self.gamepad_data[idx])
                
                # 创建动作向量
                env_action = [
                    robot.create_action_vector(all_prev_gripper_actions[i])
                    for i, robot in enumerate(self.env.robots)
                ]
                
                # 获取每个设备的动作
                should_reset = False
                for idx, device in enumerate(self.devices):
                    active_robot = self.env.robots[device.active_robot]
                    
                    # 获取动作
                    input_ac_dict = device.input2action()
                    
                    # 如果需要重置
                    if input_ac_dict is None:
                        should_reset = True
                        break
                    
                    # 构建动作字典
                    action_dict = {}
                    for arm in active_robot.arms:
                        if isinstance(active_robot.composite_controller, WholeBody):
                            controller_input_type = active_robot.composite_controller.joint_action_policy.input_type
                        else:
                            controller_input_type = active_robot.part_controllers[arm].input_type
                        
                        if controller_input_type == "delta":
                            action_dict[arm] = input_ac_dict[f"{arm}_delta"]
                        elif controller_input_type == "absolute":
                            action_dict[arm] = input_ac_dict[f"{arm}_abs"]
                        else:
                            raise ValueError(f"未知的控制器输入类型: {controller_input_type}")
                    
                    # 更新机器人动作
                    env_action[device.active_robot] = active_robot.create_action_vector(action_dict)
                    
                    # 保存抓取器状态
                    for gripper_ac in all_prev_gripper_actions[device.active_robot]:
                        if gripper_ac in action_dict:
                            all_prev_gripper_actions[device.active_robot][gripper_ac] = action_dict[gripper_ac]
                
                if should_reset:
                    print("接收到重置信号")
                    break
                
                # 执行动作
                env_action = np.concatenate(env_action)
                obs, reward, done, info = self.env.step(env_action)
                self.env.render()
                
                # 限制帧率 (20 Hz)
                elapsed = asyncio.get_event_loop().time() - loop_start
                sleep_time = max(0, 1.0 / 20.0 - elapsed)
                if sleep_time > 0:
                    await asyncio.sleep(sleep_time)
                    
    async def run(self):
        """运行服务器"""
        print(f"WebSocket 服务器启动在 ws://{self.host}:{self.port}")
        
        # 启动 WebSocket 服务器
        async with websockets.serve(self.handle_client, self.host, self.port):
            # 同时运行仿真循环
            await self.simulation_loop()


def main():
    parser = argparse.ArgumentParser(description="Robosuite Joycon Web 控制服务器")
    parser.add_argument("--environment", type=str, default="Lift", help="环境名称")
    parser.add_argument("--robots", nargs="+", type=str, default=["Panda"], help="机器人名称")
    parser.add_argument("--config", type=str, default="default", help="环境配置")
    parser.add_argument("--controller", type=str, default=None, help="控制器类型")
    parser.add_argument("--num-joycons", type=int, default=1, choices=[1, 2], help="手柄数量")
    parser.add_argument("--host", type=str, default="0.0.0.0", help="服务器主机")
    parser.add_argument("--port", type=int, default=8765, help="服务器端口")
    
    args = parser.parse_args()
    
    # 创建服务器
    server = RobosuiteJoyconServer(
        environment=args.environment,
        robots=args.robots,
        config=args.config,
        controller=args.controller,
        num_joycons=args.num_joycons,
        host=args.host,
        port=args.port,
    )
    
    # 运行服务器
    try:
        asyncio.run(server.run())
    except KeyboardInterrupt:
        print("\n服务器已停止")


if __name__ == "__main__":
    main()
