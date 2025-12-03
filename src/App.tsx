import { useState, useEffect, useRef, useCallback } from 'react';
import { joyConHIDManager, type JoyConOrientation } from './joyconHID';
import { VirtualGamepad, type GamepadState } from './components/VirtualGamepad';
import { VirtualGamepadConfig } from './components/VirtualGamepadConfig';
import { type VirtualGamepadConfig as VirtualGamepadConfigType, loadConfig } from './utils/virtualGamepadConfig';

interface WebSocketState {
  connected: boolean;
  url: string;
  environment: string;
  numJoycons: number;
}

function App() {
  const [gamepads, setGamepads] = useState<(GamepadState | null)[]>([null, null, null, null]);
  
  // 自动检测 WebSocket 地址：如果通过 IP 访问，使用相同 IP；否则使用 localhost
  const getDefaultWsUrl = () => {
    const hostname = window.location.hostname;
    // 如果是 IP 地址或非 localhost，使用当前主机名
    if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
      return `ws://${hostname}:8765`;
    }
    return 'ws://localhost:8765';
  };
  
  const [wsState, setWsState] = useState<WebSocketState>({
    connected: false,
    url: getDefaultWsUrl(),
    environment: 'Lift',
    numJoycons: 1,
  });
  const [serverUrl, setServerUrl] = useState(getDefaultWsUrl());
  const [controlMode, setControlMode] = useState<'single' | 'bimanual'>('single');
  const [imuOrientations, setImuOrientations] = useState<(JoyConOrientation | null)[]>([null, null, null, null]);
  
  // 虚拟手柄状态管理
  const [virtualGamepadEnabled, setVirtualGamepadEnabled] = useState<boolean[]>([false, false]);
  const [virtualGamepadStates, setVirtualGamepadStates] = useState<(GamepadState | null)[]>([null, null]);
  
  // 虚拟手柄配置管理
  const [virtualGamepadConfig, setVirtualGamepadConfig] = useState<VirtualGamepadConfigType>(loadConfig());
  
  // 手柄源类型：'physical' | 'virtual'
  type GamepadSource = 'physical' | 'virtual';
  const getGamepadSource = (slotIndex: number): GamepadSource => {
    return virtualGamepadEnabled[slotIndex] ? 'virtual' : 'physical';
  };
  
  const wsRef = useRef<WebSocket | null>(null);
  const imuListenersRef = useRef<Array<((orientation: JoyConOrientation) => void) | null>>([null, null, null, null]);

  const connectImu = async (slotIndex: number) => {
    try {
      const listener = (orientation: JoyConOrientation) => {
        setImuOrientations((prev) => {
          const next = [...prev];
          next[slotIndex] = orientation;
          return next;
        });
      };
      imuListenersRef.current[slotIndex] = listener;
      joyConHIDManager.onOrientation(slotIndex, listener);
      await joyConHIDManager.connect(slotIndex);
    } catch (error) {
      console.error('连接 Joy-Con IMU 失败:', error);
      if (imuListenersRef.current[slotIndex]) {
        joyConHIDManager.offOrientation(slotIndex);
        imuListenersRef.current[slotIndex] = null;
      }
    }
  };

  // WebSocket 连接管理
  const connectWebSocket = () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      console.log('WebSocket 已连接');
      return;
    }

    try {
      const ws = new WebSocket(serverUrl);
      
      ws.onopen = () => {
        console.log('WebSocket 已连接到服务器');
        setWsState(prev => ({ ...prev, connected: true }));
        
        // 请求服务器状态
        ws.send(JSON.stringify({ type: 'request_state' }));
      };
      
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'state_update') {
            setWsState(prev => ({
              ...prev,
              environment: data.environment || prev.environment,
              numJoycons: data.num_joycons || prev.numJoycons,
            }));
          }
        } catch (e) {
          console.error('解析服务器消息失败:', e);
        }
      };
      
      ws.onerror = (error) => {
        console.error('WebSocket 错误:', error);
        alert('WebSocket 连接错误！请确认：\n1. 后端服务器是否正在运行\n2. 服务器地址是否正确\n3. 防火墙是否允许连接');
      };
      
      ws.onclose = (event) => {
        console.log('WebSocket 连接已关闭', event);
        if (event.code !== 1000) {
          // 非正常关闭
          alert(`WebSocket 连接失败！\n错误代码: ${event.code}\n原因: ${event.reason || '无法连接到服务器'}\n\n请检查：\n1. 后端服务器是否运行在 ${serverUrl}\n2. 防火墙设置\n3. 网络连接`);
        }
        setWsState(prev => ({ ...prev, connected: false }));
        wsRef.current = null;
      };
      
      wsRef.current = ws;
    } catch (error) {
      console.error('连接 WebSocket 失败:', error);
    }
  };

  const disconnectWebSocket = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
      setWsState(prev => ({ ...prev, connected: false }));
    }
  };

  // 发送手柄数据到服务器
  const sendGamepadData = (gamepadIndex: number, gamepad: GamepadState) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      const orientation = imuOrientations[gamepadIndex];
      const data = {
        type: 'gamepad_update',
        index: gamepadIndex,
        data: {
          axes: gamepad.axes,
          buttons: gamepad.buttons,
          timestamp: gamepad.timestamp,
          orientation: orientation
            ? [orientation.rollDeg, orientation.pitchDeg, orientation.yawDeg]
            : undefined,
        }
      };
      wsRef.current.send(JSON.stringify(data));
    }
  };

  /**
   * 虚拟手柄数据更新回调函数
   */
  const handleVirtualGamepadUpdate = useCallback((index: number, state: GamepadState) => {
    setVirtualGamepadStates(prev => {
      const next = [...prev];
      next[index] = state;
      return next;
    });
  }, []);

  /**
   * 切换虚拟/物理手柄
   * 切换时重置虚拟手柄状态
   */
  const toggleGamepadSource = (slotIndex: number) => {
    const willEnableVirtual = !virtualGamepadEnabled[slotIndex];
    
    // 更新启用状态
    setVirtualGamepadEnabled(prev => {
      const next = [...prev];
      next[slotIndex] = willEnableVirtual;
      return next;
    });
    
    // 如果切换到虚拟手柄，重置虚拟手柄状态
    if (willEnableVirtual) {
      setVirtualGamepadStates(prev => {
        const next = [...prev];
        next[slotIndex] = null; // 重置状态，VirtualGamepad 组件会初始化
        return next;
      });
    }
    
    // 如果切换到物理手柄，发送一次全零状态清除后端状态
    if (!willEnableVirtual && wsRef.current?.readyState === WebSocket.OPEN) {
      const resetState: GamepadState = {
        index: slotIndex,
        id: 'reset',
        connected: true,
        timestamp: Date.now(),
        mapping: 'standard',
        buttons: Array(20).fill(0),
        axes: Array(4).fill(0),
      };
      sendGamepadData(slotIndex, resetState);
    }
  };

  useEffect(() => {
    const updateGamepads = () => {
      const gamepadArray = navigator.getGamepads();
      const newGamepads: (GamepadState | null)[] = [null, null, null, null];

      for (let i = 0; i < 4; i++) {
        const gamepad = gamepadArray[i];
        if (gamepad) {
          newGamepads[i] = {
            index: gamepad.index,
            id: gamepad.id,
            connected: gamepad.connected,
            timestamp: gamepad.timestamp,
            mapping: gamepad.mapping,
            vibrationActuator: !!gamepad.vibrationActuator,
            buttons: gamepad.buttons.map(button => typeof button === 'object' ? button.value : button),
            axes: gamepad.axes.slice()
          };
          
          // 如果 WebSocket 已连接，发送数据（仅当未启用虚拟手柄时）
          if (wsState.connected && i < (controlMode === 'bimanual' ? 2 : 1) && !virtualGamepadEnabled[i]) {
            sendGamepadData(i, newGamepads[i]!);
          }
        }
      }
      setGamepads(newGamepads);
    };

    const handleGamepadConnected = (e: GamepadEvent) => {
      console.log('手柄已连接:', e.gamepad);
      updateGamepads();
    };

    const handleGamepadDisconnected = (e: GamepadEvent) => {
      console.log('手柄已断开:', e.gamepad);
      updateGamepads();
    };

    window.addEventListener('gamepadconnected', handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', handleGamepadDisconnected);

    // Poll for gamepad state updates
    const interval = setInterval(updateGamepads, 16); // 60fps

    return () => {
      window.removeEventListener('gamepadconnected', handleGamepadConnected);
      window.removeEventListener('gamepaddisconnected', handleGamepadDisconnected);
      clearInterval(interval);
    };
  }, [wsState.connected, controlMode, virtualGamepadEnabled]);

  // 虚拟手柄数据发送循环（60Hz）
  useEffect(() => {
    if (!wsState.connected) return;

    const sendVirtualGamepadData = () => {
      const numGamepads = controlMode === 'bimanual' ? 2 : 1;
      
      for (let i = 0; i < numGamepads; i++) {
        if (virtualGamepadEnabled[i] && virtualGamepadStates[i]) {
          sendGamepadData(i, virtualGamepadStates[i]!);
        }
      }
    };

    const interval = setInterval(sendVirtualGamepadData, 16); // 60Hz

    return () => {
      clearInterval(interval);
    };
  }, [wsState.connected, controlMode, virtualGamepadEnabled, virtualGamepadStates]);

  // 清理 WebSocket 连接
  useEffect(() => {
    return () => {
      disconnectWebSocket();
      imuListenersRef.current.forEach((listener, index) => {
        if (listener) {
          joyConHIDManager.offOrientation(index);
        }
      });
      joyConHIDManager.disconnect();
    };
  }, []);

  const connectedGamepads = gamepads.filter(gp => gp !== null);
  const primaryGamepad = connectedGamepads[0] || null;
  const secondaryGamepad = controlMode === 'bimanual' ? connectedGamepads[1] || null : null;

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Header */}
      <header className="bg-gray-900 text-white">
        <div className="container mx-auto px-4">
          <div className="flex items-center justify-between py-3">
            <div className="flex items-center space-x-8">
              <h1 className="text-xl font-bold">
                ROBOSUITE<span className="text-gray-400">JOYCON</span>
              </h1>
              <span className="text-sm text-gray-400">远程 Joycon 控制系统</span>
            </div>
          </div>

          {/* Connection Status */}
          <div className="border-t border-gray-700 py-3">
            <div className="flex items-center space-x-4">
              <div className={`flex items-center space-x-2 px-3 py-1 rounded ${wsState.connected ? 'bg-green-600' : 'bg-red-600'}`}>
                <div className={`w-2 h-2 rounded-full ${wsState.connected ? 'bg-green-300' : 'bg-red-300'} animate-pulse`} />
                <span className="text-sm">{wsState.connected ? '已连接' : '未连接'}</span>
              </div>
              {wsState.connected && (
                <>
                  <span className="text-sm text-gray-300">环境: {wsState.environment}</span>
                  <span className="text-sm text-gray-300">手柄: {wsState.numJoycons}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Left Column - Connection & Gamepads */}
          <div className="lg:col-span-2 space-y-6">
            
            {/* WebSocket Connection */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-xl font-bold mb-4">服务器连接</h2>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    WebSocket 服务器地址
                  </label>
                  <input
                    type="text"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    disabled={wsState.connected}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md disabled:bg-gray-100"
                    placeholder="ws://localhost:8765"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    控制模式
                  </label>
                  <select
                    value={controlMode}
                    onChange={(e) => setControlMode(e.target.value as 'single' | 'bimanual')}
                    disabled={wsState.connected}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md disabled:bg-gray-100"
                  >
                    <option value="single">单手柄 (Single Joycon)</option>
                    <option value="bimanual">双手柄 (Bimanual)</option>
                  </select>
                </div>
                
                <div className="flex space-x-3">
                  {!wsState.connected ? (
                    <button
                      onClick={connectWebSocket}
                      className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition"
                    >
                      连接服务器
                    </button>
                  ) : (
                    <button
                      onClick={disconnectWebSocket}
                      className="flex-1 bg-red-600 text-white px-4 py-2 rounded-md hover:bg-red-700 transition"
                    >
                      断开连接
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Gamepad Status */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-xl font-bold mb-4">手柄状态</h2>

              {/* Gamepad Slots */}
              <div className="grid grid-cols-2 gap-4 mb-6">
                {(controlMode === 'bimanual' ? [0, 1] : [0]).map((slotIndex) => {
                  const gamepad = gamepads[slotIndex];
                  const isVirtualEnabled = virtualGamepadEnabled[slotIndex];
                  return (
                    <div
                      key={`gamepad-slot-${slotIndex}`}
                      className={`p-4 rounded-lg border-2 ${
                        isVirtualEnabled
                          ? 'border-purple-500 bg-purple-50'
                          : gamepad 
                          ? 'border-blue-500 bg-blue-50' 
                          : 'border-gray-300 bg-gray-50'
                      }`}
                    >
                      <div className="font-medium text-gray-700 mb-2">
                        {slotIndex === 0 ? '右手柄 (Right)' : '左手柄 (Left)'}
                      </div>
                      <div className="text-sm text-gray-600">
                        {/* 手柄源类型显示 */}
                        <div className="mb-2 px-2 py-1 rounded text-xs font-semibold text-center">
                          {isVirtualEnabled ? (
                            <span className="text-purple-700 bg-purple-100 px-2 py-1 rounded">
                              当前: 虚拟手柄
                            </span>
                          ) : gamepad ? (
                            <span className="text-blue-700 bg-blue-100 px-2 py-1 rounded">
                              当前: 物理手柄
                            </span>
                          ) : (
                            <span className="text-gray-500 bg-gray-100 px-2 py-1 rounded">
                              当前: 未连接
                            </span>
                          )}
                        </div>

                        {/* 虚拟/物理手柄切换按钮 */}
                        <div className="mb-3">
                          <button
                            onClick={() => toggleGamepadSource(slotIndex)}
                            className={`w-full text-xs py-2 rounded font-semibold transition ${
                              isVirtualEnabled
                                ? 'bg-purple-600 text-white hover:bg-purple-700'
                                : 'bg-blue-600 text-white hover:bg-blue-700'
                            }`}
                          >
                            {isVirtualEnabled ? '🎮 切换到物理手柄' : '🎮 切换到虚拟手柄'}
                          </button>
                        </div>

                        {isVirtualEnabled ? (
                          <div className="text-purple-600 font-semibold text-center">✓ 虚拟手柄模式</div>
                        ) : gamepad ? (
                          <>
                            <div className="font-mono text-xs mb-1">{gamepad.id}</div>
                            <div className="text-green-600">✓ 已连接</div>
                            <div className="mt-3 space-y-2">
                              {'hid' in navigator ? (
                                <button
                                  onClick={() => connectImu(slotIndex)}
                                  disabled={!!imuOrientations[slotIndex]}
                                  className={`w-full text-xs py-1 rounded transition ${
                                    imuOrientations[slotIndex]
                                      ? 'bg-indigo-200 text-indigo-500 cursor-not-allowed'
                                      : 'bg-indigo-600 text-white hover:bg-indigo-700'
                                  }`}
                                >
                                  {imuOrientations[slotIndex] ? 'IMU 已连接' : '连接 Joy-Con IMU'}
                                </button>
                              ) : (
                                <div className="text-xs text-gray-500">浏览器暂不支持 WebHID</div>
                              )}
                              {imuOrientations[slotIndex] && (
                                <div className="text-xs text-gray-600">
                                  <div>Roll: {imuOrientations[slotIndex]!.rollDeg.toFixed(1)}°</div>
                                  <div>Pitch: {imuOrientations[slotIndex]!.pitchDeg.toFixed(1)}°</div>
                                  <div>Yaw: {imuOrientations[slotIndex]!.yawDeg.toFixed(1)}°</div>
                                </div>
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="text-gray-400">未检测到</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Primary Gamepad Details */}
              {primaryGamepad && (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold">主手柄详情</h3>
                    <span className={`text-xs px-3 py-1 rounded-full font-semibold ${
                      virtualGamepadEnabled[0]
                        ? 'bg-purple-100 text-purple-700'
                        : 'bg-blue-100 text-blue-700'
                    }`}>
                      {virtualGamepadEnabled[0] ? '虚拟手柄' : '物理手柄'}
                    </span>
                  </div>
                  
                  {/* Button Values */}
                  <div className="mb-4">
                    <div className="text-sm text-gray-600 mb-2">按钮状态</div>
                    <div className="grid grid-cols-10 gap-1 text-xs">
                      {Array.from({ length: 20 }, (_, i) => (
                        <div
                          key={`button-${i}`}
                          className={`text-center p-1 rounded ${
                            (primaryGamepad.buttons[i] || 0) > 0.5
                              ? 'bg-red-500 text-white'
                              : 'bg-gray-200 text-gray-600'
                          }`}
                        >
                          {i}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Axes Values */}
                  <div>
                    <div className="text-sm text-gray-600 mb-2">摇杆轴</div>
                    <div className="grid grid-cols-4 gap-2 text-xs">
                      {primaryGamepad.axes.map((axis, i) => (
                        <div key={`axis-${i}`} className="bg-gray-100 p-2 rounded">
                          <div className="text-gray-500">轴 {i}</div>
                          <div className="font-mono font-semibold">{axis.toFixed(3)}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Analog Sticks Visualization */}
                  <div className="grid grid-cols-2 gap-6 mt-6">
                    {/* Left Stick */}
                    <div>
                      <h4 className="text-sm font-medium text-gray-600 mb-2 text-center">左摇杆</h4>
                      <div className="relative w-32 h-32 mx-auto bg-gray-100 rounded-full border-2 border-gray-300">
                        <div className="absolute inset-4 border border-gray-400 rounded-full" />
                        <div
                          className="absolute w-3 h-3 bg-blue-600 rounded-full transform -translate-x-1/2 -translate-y-1/2"
                          style={{
                            left: `${50 + (primaryGamepad.axes[0] || 0) * 40}%`,
                            top: `${50 + (primaryGamepad.axes[1] || 0) * 40}%`
                          }}
                        />
                        <div className="absolute inset-x-0 top-1/2 h-px bg-gray-400" />
                        <div className="absolute inset-y-0 left-1/2 w-px bg-gray-400" />
                      </div>
                    </div>

                    {/* Right Stick */}
                    <div>
                      <h4 className="text-sm font-medium text-gray-600 mb-2 text-center">右摇杆</h4>
                      <div className="relative w-32 h-32 mx-auto bg-gray-100 rounded-full border-2 border-gray-300">
                        <div className="absolute inset-4 border border-gray-400 rounded-full" />
                        <div
                          className="absolute w-3 h-3 bg-red-600 rounded-full transform -translate-x-1/2 -translate-y-1/2"
                          style={{
                            left: `${50 + (primaryGamepad.axes[2] || 0) * 40}%`,
                            top: `${50 + (primaryGamepad.axes[3] || 0) * 40}%`
                          }}
                        />
                        <div className="absolute inset-x-0 top-1/2 h-px bg-gray-400" />
                        <div className="absolute inset-y-0 left-1/2 w-px bg-gray-400" />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {!primaryGamepad && (
                <div className="text-center py-8">
                  <div className="text-gray-400 mb-2">
                    <svg className="w-12 h-12 mx-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                  </div>
                  <p className="text-gray-600">请连接手柄并按下任意按钮</p>
                  <p className="text-sm text-gray-400 mt-2">支持 Nintendo Switch Joy-Con 和其他标准游戏手柄</p>
                </div>
              )}
            </div>
          </div>

          {/* Right Column - Info & Controls */}
          <div className="space-y-6">
            
            {/* Virtual Gamepad Configuration */}
            <VirtualGamepadConfig
              onConfigChange={setVirtualGamepadConfig}
              className="mb-6"
            />

            {/* Virtual Gamepads */}
            {(controlMode === 'bimanual' ? [0, 1] : [0]).map((slotIndex) => {
              if (!virtualGamepadEnabled[slotIndex]) return null;
              
              return (
                <VirtualGamepad
                  key={`virtual-gamepad-${slotIndex}-${virtualGamepadEnabled[slotIndex] ? 'enabled' : 'disabled'}`}
                  index={slotIndex}
                  device={slotIndex === 0 ? 'right' : 'left'}
                  enabled={virtualGamepadEnabled[slotIndex]}
                  onStateChange={(state) => handleVirtualGamepadUpdate(slotIndex, state)}
                  sensitivity={virtualGamepadConfig.sensitivity}
                  position={virtualGamepadConfig.position}
                />
              );
            })}

            {/* Control Instructions */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-xl font-bold mb-4">控制说明</h2>
              {controlMode === 'single' ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <div className="font-semibold text-gray-700">左摇杆</div>
                    <div className="text-gray-600">控制机械臂 X-Y 平面移动</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">R 肩键</div>
                    <div className="text-gray-600">控制末端执行器上升</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">摇杆按压</div>
                    <div className="text-gray-600">按下当前摇杆让末端执行器下降</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">ZR</div>
                    <div className="text-gray-600">切换抓取器开/合状态（单击切换）</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">右摇杆</div>
                    <div className="text-gray-600">默认控制 Yaw / Pitch；启用 IMU 后可用作姿态微调</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">SL / SR</div>
                    <div className="text-gray-600">微调 Roll 或在无 IMU 时作为主要 Roll 控制</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">+ / HOME</div>
                    <div className="text-gray-600">+ 触发环境重置，HOME 将姿态回到初始偏置</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 text-sm">
                  <div>
                    <div className="font-semibold text-gray-700">右手柄（控制右臂）</div>
                    <div className="text-gray-600">左摇杆控制 X-Y；R 肩键 / 摇杆按压分别负责上升 / 下降；ZR 切换抓取器；旋转 Joy-Con 可在启用 IMU 后直接控制姿态，右摇杆与 SL / SR 可辅助微调。</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">左手柄（控制左臂）</div>
                    <div className="text-gray-600">左摇杆控制 X-Y；L 肩键 / 摇杆按压负责上升 / 下降；ZL 切换抓取器；若该手柄授权 IMU，可直接旋转 Joy-Con 控制姿态，否则使用摇杆 + SL / SR 方案。</div>
                  </div>
                  <div>
                    <div className="font-semibold text-gray-700">+ / HOME</div>
                    <div className="text-gray-600">任意手柄按下 + 可触发环境重置，HOME 将姿态回到初始偏置</div>
                  </div>
                </div>
              )}
              <p className="mt-3 text-xs text-gray-500 space-y-1">
                <span className="block">提示：原生 Joy-Con 控制器会读取 IMU，旋转整只手柄即可改变末端姿态。</span>
                <span className="block">浏览器授权 WebHID（点击“连接 Joy-Con IMU”）后，可直接旋转 Joy-Con 控制 Roll / Pitch / Yaw；未授权或不支持 WebHID 时，将自动退回到右摇杆配合 SL/SR 的姿态控制。</span>
                <span className="block">当前每个浏览器会话仅支持一支 Joy-Con 建立 IMU 通道，双 Joy-Con 模式下建议先连接主控手柄的 IMU。</span>
              </p>
            </div>

            {/* System Info */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-xl font-bold mb-4">系统信息</h2>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">浏览器支持:</span>
                  <span className="font-semibold text-green-600">
                    {'getGamepads' in navigator ? '✓ 支持' : '✗ 不支持'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">WebSocket:</span>
                  <span className="font-semibold">
                    {'WebSocket' in window ? '✓ 支持' : '✗ 不支持'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">已连接手柄:</span>
                  <span className="font-semibold">{connectedGamepads.length}</span>
                </div>
              </div>
            </div>

            {/* Usage Tips */}
            <div className="bg-blue-50 rounded-lg shadow-sm p-6 border border-blue-200">
              <h3 className="font-bold text-blue-900 mb-3">💡 使用提示</h3>
              <ul className="space-y-2 text-sm text-blue-800">
                <li>• 首先启动 Python 后端服务器</li>
                <li>• 通过蓝牙连接 Joy-Con 到电脑</li>
                <li>• 在浏览器中按下任意按钮激活手柄</li>
                <li>• 点击"连接服务器"开始控制</li>
                <li>• 双手柄模式需要两个 Joy-Con；IMU 可任选一只授权</li>
                <li>• 需要 IMU 时请使用 Chrome / Edge 并在控制面板点击“连接 Joy-Con IMU”</li>
              </ul>
            </div>

            {/* Server Commands */}
            <div className="bg-gray-50 rounded-lg shadow-sm p-6 border border-gray-300">
              <h3 className="font-bold text-gray-900 mb-3">服务器启动命令</h3>
              <div className="space-y-3">
                <div>
                  <div className="text-xs text-gray-600 mb-1">单手柄模式:</div>
                  <code className="block bg-gray-900 text-green-400 p-2 rounded text-xs overflow-x-auto">
                    python server.py --environment Lift --robots Panda --num-joycons 1
                  </code>
                </div>
                <div>
                  <div className="text-xs text-gray-600 mb-1">双手柄模式:</div>
                  <code className="block bg-gray-900 text-green-400 p-2 rounded text-xs overflow-x-auto">
                    python server.py --environment TwoArmLift --robots Panda Panda --config parallel --num-joycons 2
                  </code>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="bg-gray-200 py-4 mt-12">
        <div className="container mx-auto px-4 text-center text-sm text-gray-600">
          <p>
            Robosuite Joycon 远程控制系统 | 基于 Gamepad API 和 WebSocket
          </p>
        </div>
      </footer>
    </div>
  );
}

export default App;
