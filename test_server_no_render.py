#!/usr/bin/env python
"""
测试无渲染模式的服务器
"""

import sys
sys.path.insert(0, "/home/kewei/17robo/robosuite-joycon-web")

from server import JoyconWebController, RobosuiteJoyconServer
import numpy as np
import robosuite as suite
from robosuite import load_composite_controller_config

print("测试 JoyconWebController...")

# 创建环境（无渲染）
controller_config = load_composite_controller_config(
    controller=None,
    robot="Panda",
)

env = suite.make(
    env_name="Lift",
    robots=["Panda"],
    controller_configs=controller_config,
    has_renderer=False,  # 无渲染器
    has_offscreen_renderer=False,
    ignore_done=True,
    use_camera_obs=False,
    reward_shaping=True,
    control_freq=20,
    hard_reset=False,
)

print("✓ 环境创建成功")

# 创建控制器
device = JoyconWebController(
    env=env,
    device="right",
    active_robo=0
)

print("✓ 控制器创建成功")

# 开始控制
device.start_control()
print("✓ 控制器已启动")

# 重置环境
obs = env.reset()
print("✓ 环境已重置")

# 模拟手柄数据
gamepad_data = {
    "axes": [0.5, -0.3, 0.0, 0.0],  # 左摇杆有输入
    "buttons": [0.0] * 20,
    "timestamp": 1234.56
}

# 更新手柄数据
device.update_from_gamepad(gamepad_data)
print("✓ 手柄数据更新成功")

# 获取动作
action_dict = device.input2action()
if action_dict is None:
    print("✗ input2action 返回 None")
    sys.exit(1)

print(f"✓ 动作字典创建成功，包含键: {list(action_dict.keys())}")

# 检查动作维度
for key, value in action_dict.items():
    print(f"  {key}: shape={value.shape if hasattr(value, 'shape') else 'scalar'}")

# 创建完整动作向量
robot = env.robots[0]
try:
    action_vector = robot.create_action_vector(action_dict)
    print(f"✓ 动作向量创建成功: shape={action_vector.shape}, expected={env.action_dim}")
    
    if len(action_vector) != env.action_dim:
        print(f"✗ 动作向量维度不匹配: {len(action_vector)} != {env.action_dim}")
        sys.exit(1)
        
except Exception as e:
    print(f"✗ 动作向量创建失败: {e}")
    import traceback
    traceback.print_exc()
    sys.exit(1)

# 执行动作
try:
    obs, reward, done, info = env.step(action_vector)
    print(f"✓ 动作执行成功，reward={reward:.4f}")
except Exception as e:
    print(f"✗ 动作执行失败: {e}")
    import traceback
    traceback.print_exc()
    sys.exit(1)

# 测试多个步骤
print("\n测试连续执行10步...")
for i in range(10):
    # 更新不同的手柄数据
    gamepad_data["axes"] = [
        np.sin(i * 0.1) * 0.3,
        np.cos(i * 0.1) * 0.3,
        0.0, 0.0
    ]
    
    device.update_from_gamepad(gamepad_data)
    action_dict = device.input2action()
    
    if action_dict is None:
        print(f"  步骤 {i}: 重置信号")
        break
        
    action_vector = robot.create_action_vector(action_dict)
    obs, reward, done, info = env.step(action_vector)
    
    if (i + 1) % 5 == 0:
        print(f"  步骤 {i+1}: reward={reward:.4f}")

print("\n✅ 所有测试通过！")
print("服务器核心功能正常，可以运行完整服务器。")
print("\n提示：如果完整服务器卡住，可能是渲染器问题。")
print("建议：在无GUI环境中使用 has_renderer=False")
