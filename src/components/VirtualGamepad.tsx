import { useState, useCallback, useEffect, useRef } from 'react';
import { VirtualButton } from './VirtualButton';
import { VirtualStick } from './VirtualStick';
import './VirtualGamepad.css';

/**
 * 虚拟手柄状态接口 - 与 Gamepad API 兼容
 */
export interface GamepadState {
  index: number;
  id: string;
  connected: boolean;
  timestamp: number;
  mapping: string;
  vibrationActuator?: boolean;
  buttons: number[];
  axes: number[];
}

/**
 * 虚拟手柄组件 Props
 */
export interface VirtualGamepadProps {
  index: number;                    // 手柄索引 (0 或 1)
  device: 'right' | 'left';         // 手柄类型
  enabled: boolean;                 // 是否启用
  onStateChange: (state: GamepadState) => void;  // 状态变化回调
  sensitivity?: number;             // 摇杆灵敏度 (0.5 - 2.0)
  position?: 'left' | 'right' | 'bottom';  // 显示位置
}

/**
 * 按钮映射常量
 */
const BUTTON_MAPPING = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  L: 4,
  R: 5,
  ZL: 6,
  ZR: 7,
  MINUS: 8,
  PLUS: 9,
  LEFT_STICK: 10,
  RIGHT_STICK: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
  HOME: 16,
  CAPTURE: 17,
  SL: 18,
  SR: 19,
};

/**
 * 轴映射常量
 */
const AXES_MAPPING = {
  LEFT_STICK_X: 0,
  LEFT_STICK_Y: 1,
  RIGHT_STICK_X: 2,
  RIGHT_STICK_Y: 3,
};

/**
 * 虚拟手柄核心组件
 * 
 * 模拟 Nintendo Switch Joy-Con 手柄的所有功能
 * 生成与 Gamepad API 兼容的数据格式
 */
export function VirtualGamepad({
  index,
  device,
  enabled,
  onStateChange,
  sensitivity = 1.0,
  position = 'right',
}: VirtualGamepadProps) {
  // 按钮状态管理 (20 个按钮)
  const [buttons, setButtons] = useState<number[]>(new Array(20).fill(0));
  
  // 摇杆状态管理 (4 个轴值)
  const [axes, setAxes] = useState<number[]>(new Array(4).fill(0));
  
  // 左摇杆位置
  const [leftStick, setLeftStick] = useState({ x: 0, y: 0 });
  
  // 右摇杆位置
  const [rightStick, setRightStick] = useState({ x: 0, y: 0 });

  // FPS 计数器状态
  const [fps, setFps] = useState(0);
  const [updateCount, setUpdateCount] = useState(0);
  const lastFpsUpdate = useRef(performance.now());

  /**
   * 生成 Gamepad API 兼容的状态数据
   */
  const getGamepadState = useCallback((): GamepadState => {
    return {
      index,
      id: `Virtual ${device === 'right' ? 'Right' : 'Left'} Joy-Con`,
      connected: enabled,
      timestamp: performance.now(),
      mapping: 'virtual',
      vibrationActuator: false,
      buttons: [...buttons],
      axes: [...axes],
    };
  }, [index, device, enabled, buttons, axes]);

  /**
   * 处理按钮按下
   */
  const handleButtonPress = useCallback((buttonIndex: number) => {
    if (!enabled) return;
    
    setButtons(prev => {
      const next = [...prev];
      next[buttonIndex] = 1.0;
      return next;
    });
  }, [enabled]);

  /**
   * 处理按钮释放
   */
  const handleButtonRelease = useCallback((buttonIndex: number) => {
    if (!enabled) return;
    
    setButtons(prev => {
      const next = [...prev];
      next[buttonIndex] = 0.0;
      return next;
    });
  }, [enabled]);

  /**
   * 处理摇杆移动
   */
  const handleStickMove = useCallback((stick: 'left' | 'right', x: number, y: number) => {
    if (!enabled) return;
    
    // 应用灵敏度
    const adjustedX = x * sensitivity;
    const adjustedY = y * sensitivity;
    
    // 限制范围在 -1.0 到 1.0
    const clampedX = Math.max(-1.0, Math.min(1.0, adjustedX));
    const clampedY = Math.max(-1.0, Math.min(1.0, adjustedY));
    
    if (stick === 'left') {
      setLeftStick({ x: clampedX, y: clampedY });
      setAxes(prev => {
        const next = [...prev];
        next[AXES_MAPPING.LEFT_STICK_X] = clampedX;
        next[AXES_MAPPING.LEFT_STICK_Y] = clampedY;
        return next;
      });
    } else {
      setRightStick({ x: clampedX, y: clampedY });
      setAxes(prev => {
        const next = [...prev];
        next[AXES_MAPPING.RIGHT_STICK_X] = clampedX;
        next[AXES_MAPPING.RIGHT_STICK_Y] = clampedY;
        return next;
      });
    }
  }, [enabled, sensitivity]);

  /**
   * 重置摇杆位置
   */
  const resetStick = useCallback((stick: 'left' | 'right') => {
    if (!enabled) return;
    
    if (stick === 'left') {
      setLeftStick({ x: 0, y: 0 });
      setAxes(prev => {
        const next = [...prev];
        next[AXES_MAPPING.LEFT_STICK_X] = 0;
        next[AXES_MAPPING.LEFT_STICK_Y] = 0;
        return next;
      });
    } else {
      setRightStick({ x: 0, y: 0 });
      setAxes(prev => {
        const next = [...prev];
        next[AXES_MAPPING.RIGHT_STICK_X] = 0;
        next[AXES_MAPPING.RIGHT_STICK_Y] = 0;
        return next;
      });
    }
  }, [enabled]);

  /**
   * 当状态变化时，通知父组件
   * 使用 useRef 来避免无限循环
   */
  const stateChangeTimeoutRef = useRef<number | null>(null);
  
  useEffect(() => {
    if (!enabled) return;
    
    // 使用 requestAnimationFrame 来批量处理状态更新
    if (stateChangeTimeoutRef.current !== null) {
      cancelAnimationFrame(stateChangeTimeoutRef.current);
    }
    
    stateChangeTimeoutRef.current = requestAnimationFrame(() => {
      const state = getGamepadState();
      onStateChange(state);
      
      // 更新计数器用于 FPS 计算
      setUpdateCount(prev => prev + 1);
      stateChangeTimeoutRef.current = null;
    });
    
    return () => {
      if (stateChangeTimeoutRef.current !== null) {
        cancelAnimationFrame(stateChangeTimeoutRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buttons, axes, enabled]);

  /**
   * 计算 FPS（每秒更新一次）
   */
  useEffect(() => {
    const interval = setInterval(() => {
      const now = performance.now();
      const elapsed = (now - lastFpsUpdate.current) / 1000;
      
      if (elapsed > 0) {
        setFps(Math.round(updateCount / elapsed));
        setUpdateCount(0);
        lastFpsUpdate.current = now;
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [updateCount]);

  /**
   * 处理设备方向变化
   */
  useEffect(() => {
    const handleOrientationChange = () => {
      // 强制重新渲染以适应新的屏幕尺寸
      window.dispatchEvent(new Event('resize'));
    };

    window.addEventListener('orientationchange', handleOrientationChange);
    window.addEventListener('resize', handleOrientationChange);

    return () => {
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.removeEventListener('resize', handleOrientationChange);
    };
  }, []);

  /**
   * 防止页面滚动和缩放（移动设备优化）
   */
  useEffect(() => {
    const preventDefaultTouch = (e: TouchEvent) => {
      // 只在虚拟手柄区域内阻止默认行为
      const target = e.target as HTMLElement;
      if (target.closest('.virtual-gamepad')) {
        e.preventDefault();
      }
    };

    // 添加被动事件监听器以提高性能
    document.addEventListener('touchmove', preventDefaultTouch, { passive: false });
    document.addEventListener('touchstart', preventDefaultTouch, { passive: false });

    return () => {
      document.removeEventListener('touchmove', preventDefaultTouch);
      document.removeEventListener('touchstart', preventDefaultTouch);
    };
  }, []);

  // 如果未启用，不渲染
  if (!enabled) {
    return null;
  }

  // 渲染右手柄布局
  if (device === 'right') {
    return (
      <div 
        className={`virtual-gamepad virtual-gamepad-mobile bg-gradient-to-br from-red-50 to-red-100 rounded-2xl shadow-xl p-6 border-4 border-red-300 ${
          position === 'bottom' ? 'w-full max-w-md mx-auto' : 'w-80'
        }`}
        style={{ touchAction: 'none' }}
      >
        {/* 手柄标题 */}
        <div className="mb-4 text-center">
          <h3 className="text-xl font-bold text-red-800">右手柄</h3>
          <p className="text-xs text-red-600">Right Joy-Con</p>
        </div>

        {/* 手柄主体 */}
        <div className="bg-white rounded-xl p-4 shadow-inner">
          {/* 顶部肩键 */}
          <div className="flex justify-between mb-4">
            <VirtualButton
              label="ZR"
              pressed={buttons[BUTTON_MAPPING.ZR] > 0.5}
              onPress={() => handleButtonPress(BUTTON_MAPPING.ZR)}
              onRelease={() => handleButtonRelease(BUTTON_MAPPING.ZR)}
              variant="shoulder"
              size="small"
            />
            <VirtualButton
              label="R"
              pressed={buttons[BUTTON_MAPPING.R] > 0.5}
              onPress={() => handleButtonPress(BUTTON_MAPPING.R)}
              onRelease={() => handleButtonRelease(BUTTON_MAPPING.R)}
              variant="shoulder"
              size="small"
            />
          </div>

          {/* ABXY 按钮组 */}
          <div className="flex justify-center mb-6">
            <div className="relative w-40 h-40">
              {/* X 按钮（上） */}
              <div className="absolute top-0 left-1/2 -translate-x-1/2">
                <VirtualButton
                  label="X"
                  pressed={buttons[BUTTON_MAPPING.X] > 0.5}
                  onPress={() => handleButtonPress(BUTTON_MAPPING.X)}
                  onRelease={() => handleButtonRelease(BUTTON_MAPPING.X)}
                  variant="primary"
                  size="medium"
                />
              </div>
              {/* Y 按钮（左） */}
              <div className="absolute top-1/2 left-0 -translate-y-1/2">
                <VirtualButton
                  label="Y"
                  pressed={buttons[BUTTON_MAPPING.Y] > 0.5}
                  onPress={() => handleButtonPress(BUTTON_MAPPING.Y)}
                  onRelease={() => handleButtonRelease(BUTTON_MAPPING.Y)}
                  variant="primary"
                  size="medium"
                />
              </div>
              {/* A 按钮（右） */}
              <div className="absolute top-1/2 right-0 -translate-y-1/2">
                <VirtualButton
                  label="A"
                  pressed={buttons[BUTTON_MAPPING.A] > 0.5}
                  onPress={() => handleButtonPress(BUTTON_MAPPING.A)}
                  onRelease={() => handleButtonRelease(BUTTON_MAPPING.A)}
                  variant="primary"
                  size="medium"
                />
              </div>
              {/* B 按钮（下） */}
              <div className="absolute bottom-0 left-1/2 -translate-x-1/2">
                <VirtualButton
                  label="B"
                  pressed={buttons[BUTTON_MAPPING.B] > 0.5}
                  onPress={() => handleButtonPress(BUTTON_MAPPING.B)}
                  onRelease={() => handleButtonRelease(BUTTON_MAPPING.B)}
                  variant="primary"
                  size="medium"
                />
              </div>
            </div>
          </div>

          {/* 右摇杆 */}
          <div className="flex justify-center mb-4">
            <VirtualStick
              label="右摇杆"
              value={rightStick}
              onChange={(x, y) => handleStickMove('right', x, y)}
              sensitivity={sensitivity}
              size={100}
            />
          </div>

          {/* 系统按钮 */}
          <div className="flex justify-center gap-4 mb-4">
            <VirtualButton
              label="+"
              pressed={buttons[BUTTON_MAPPING.PLUS] > 0.5}
              onPress={() => handleButtonPress(BUTTON_MAPPING.PLUS)}
              onRelease={() => handleButtonRelease(BUTTON_MAPPING.PLUS)}
              variant="secondary"
              size="small"
            />
            <VirtualButton
              label="Home"
              pressed={buttons[BUTTON_MAPPING.HOME] > 0.5}
              onPress={() => handleButtonPress(BUTTON_MAPPING.HOME)}
              onRelease={() => handleButtonRelease(BUTTON_MAPPING.HOME)}
              variant="secondary"
              size="small"
            />
          </div>

          {/* 侧键 */}
          <div className="flex justify-center gap-4">
            <VirtualButton
              label="SL"
              pressed={buttons[BUTTON_MAPPING.SL] > 0.5}
              onPress={() => handleButtonPress(BUTTON_MAPPING.SL)}
              onRelease={() => handleButtonRelease(BUTTON_MAPPING.SL)}
              variant="secondary"
              size="small"
            />
            <VirtualButton
              label="SR"
              pressed={buttons[BUTTON_MAPPING.SR] > 0.5}
              onPress={() => handleButtonPress(BUTTON_MAPPING.SR)}
              onRelease={() => handleButtonRelease(BUTTON_MAPPING.SR)}
              variant="secondary"
              size="small"
            />
          </div>
        </div>

        {/* 状态信息 */}
        <div className="mt-3 text-xs text-red-700 text-center space-y-1">
          <div>索引: {index} | 灵敏度: {sensitivity.toFixed(1)}x</div>
        </div>

        {/* 状态可视化面板 */}
        <div className="mt-4 bg-white rounded-lg p-3 shadow-inner border border-red-200 status-panel">
        <div className="text-xs font-semibold text-red-800 mb-2 text-center">实时状态</div>
        
        {/* FPS 计数器 */}
        <div className="flex justify-between items-center mb-2 pb-2 border-b border-red-100">
          <span className="text-xs text-gray-600">数据发送频率:</span>
          <span className="text-sm font-bold text-red-600">{fps} Hz</span>
        </div>

        {/* 摇杆轴值显示 */}
        <div className="space-y-1 mb-2 pb-2 border-b border-red-100">
          <div className="text-xs font-medium text-gray-700 mb-1">右摇杆轴值:</div>
          <div className="flex justify-between text-xs">
            <span className="text-gray-600">X轴:</span>
            <span className={`font-mono font-semibold ${Math.abs(rightStick.x) > 0.1 ? 'text-red-600' : 'text-gray-400'}`}>
              {rightStick.x.toFixed(2)}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-gray-600">Y轴:</span>
            <span className={`font-mono font-semibold ${Math.abs(rightStick.y) > 0.1 ? 'text-red-600' : 'text-gray-400'}`}>
              {rightStick.y.toFixed(2)}
            </span>
          </div>
        </div>

        {/* 按钮状态统计 */}
        <div className="space-y-1">
          <div className="text-xs font-medium text-gray-700 mb-1">按钮状态:</div>
          <div className="flex justify-between text-xs">
            <span className="text-gray-600">按下数量:</span>
            <span className="font-semibold text-red-600">
              {buttons.filter(b => b > 0.5).length} / {buttons.length}
            </span>
          </div>
        </div>
        </div>
      </div>
    );
  }

  // 渲染左手柄布局
  return (
    <div 
      className={`virtual-gamepad virtual-gamepad-mobile bg-gradient-to-br from-blue-50 to-blue-100 rounded-2xl shadow-xl p-6 border-4 border-blue-300 ${
        position === 'bottom' ? 'w-full max-w-md mx-auto' : 'w-80'
      }`}
      style={{ touchAction: 'none' }}
    >
      {/* 手柄标题 */}
      <div className="mb-4 text-center">
        <h3 className="text-xl font-bold text-blue-800">左手柄</h3>
        <p className="text-xs text-blue-600">Left Joy-Con</p>
      </div>

      {/* 手柄主体 */}
      <div className="bg-white rounded-xl p-4 shadow-inner">
        {/* 顶部肩键 */}
        <div className="flex justify-between mb-4">
          <VirtualButton
            label="L"
            pressed={buttons[BUTTON_MAPPING.L] > 0.5}
            onPress={() => handleButtonPress(BUTTON_MAPPING.L)}
            onRelease={() => handleButtonRelease(BUTTON_MAPPING.L)}
            variant="shoulder"
            size="small"
          />
          <VirtualButton
            label="ZL"
            pressed={buttons[BUTTON_MAPPING.ZL] > 0.5}
            onPress={() => handleButtonPress(BUTTON_MAPPING.ZL)}
            onRelease={() => handleButtonRelease(BUTTON_MAPPING.ZL)}
            variant="shoulder"
            size="small"
          />
        </div>

        {/* 方向键 */}
        <div className="flex justify-center mb-6">
          <div className="relative w-40 h-40">
            {/* 上方向键 */}
            <div className="absolute top-0 left-1/2 -translate-x-1/2">
              <VirtualButton
                label="▲"
                pressed={buttons[BUTTON_MAPPING.DPAD_UP] > 0.5}
                onPress={() => handleButtonPress(BUTTON_MAPPING.DPAD_UP)}
                onRelease={() => handleButtonRelease(BUTTON_MAPPING.DPAD_UP)}
                variant="primary"
                size="medium"
              />
            </div>
            {/* 左方向键 */}
            <div className="absolute top-1/2 left-0 -translate-y-1/2">
              <VirtualButton
                label="◄"
                pressed={buttons[BUTTON_MAPPING.DPAD_LEFT] > 0.5}
                onPress={() => handleButtonPress(BUTTON_MAPPING.DPAD_LEFT)}
                onRelease={() => handleButtonRelease(BUTTON_MAPPING.DPAD_LEFT)}
                variant="primary"
                size="medium"
              />
            </div>
            {/* 右方向键 */}
            <div className="absolute top-1/2 right-0 -translate-y-1/2">
              <VirtualButton
                label="►"
                pressed={buttons[BUTTON_MAPPING.DPAD_RIGHT] > 0.5}
                onPress={() => handleButtonPress(BUTTON_MAPPING.DPAD_RIGHT)}
                onRelease={() => handleButtonRelease(BUTTON_MAPPING.DPAD_RIGHT)}
                variant="primary"
                size="medium"
              />
            </div>
            {/* 下方向键 */}
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2">
              <VirtualButton
                label="▼"
                pressed={buttons[BUTTON_MAPPING.DPAD_DOWN] > 0.5}
                onPress={() => handleButtonPress(BUTTON_MAPPING.DPAD_DOWN)}
                onRelease={() => handleButtonRelease(BUTTON_MAPPING.DPAD_DOWN)}
                variant="primary"
                size="medium"
              />
            </div>
          </div>
        </div>

        {/* 左摇杆 */}
        <div className="flex justify-center mb-4">
          <VirtualStick
            label="左摇杆"
            value={leftStick}
            onChange={(x, y) => handleStickMove('left', x, y)}
            sensitivity={sensitivity}
            size={100}
          />
        </div>

        {/* 系统按钮 */}
        <div className="flex justify-center gap-4 mb-4">
          <VirtualButton
            label="-"
            pressed={buttons[BUTTON_MAPPING.MINUS] > 0.5}
            onPress={() => handleButtonPress(BUTTON_MAPPING.MINUS)}
            onRelease={() => handleButtonRelease(BUTTON_MAPPING.MINUS)}
            variant="secondary"
            size="small"
          />
          <VirtualButton
            label="Capture"
            pressed={buttons[BUTTON_MAPPING.CAPTURE] > 0.5}
            onPress={() => handleButtonPress(BUTTON_MAPPING.CAPTURE)}
            onRelease={() => handleButtonRelease(BUTTON_MAPPING.CAPTURE)}
            variant="secondary"
            size="small"
          />
        </div>

        {/* 侧键 */}
        <div className="flex justify-center gap-4">
          <VirtualButton
            label="SL"
            pressed={buttons[BUTTON_MAPPING.SL] > 0.5}
            onPress={() => handleButtonPress(BUTTON_MAPPING.SL)}
            onRelease={() => handleButtonRelease(BUTTON_MAPPING.SL)}
            variant="secondary"
            size="small"
          />
          <VirtualButton
            label="SR"
            pressed={buttons[BUTTON_MAPPING.SR] > 0.5}
            onPress={() => handleButtonPress(BUTTON_MAPPING.SR)}
            onRelease={() => handleButtonRelease(BUTTON_MAPPING.SR)}
            variant="secondary"
            size="small"
          />
        </div>
      </div>

      {/* 状态信息 */}
      <div className="mt-3 text-xs text-blue-700 text-center space-y-1">
        <div>索引: {index} | 灵敏度: {sensitivity.toFixed(1)}x</div>
      </div>

      {/* 状态可视化面板 */}
      <div className="mt-4 bg-white rounded-lg p-3 shadow-inner border border-blue-200 status-panel">
        <div className="text-xs font-semibold text-blue-800 mb-2 text-center">实时状态</div>
        
        {/* FPS 计数器 */}
        <div className="flex justify-between items-center mb-2 pb-2 border-b border-blue-100">
          <span className="text-xs text-gray-600">数据发送频率:</span>
          <span className="text-sm font-bold text-blue-600">{fps} Hz</span>
        </div>

        {/* 摇杆轴值显示 */}
        <div className="space-y-1 mb-2 pb-2 border-b border-blue-100">
          <div className="text-xs font-medium text-gray-700 mb-1">左摇杆轴值:</div>
          <div className="flex justify-between text-xs">
            <span className="text-gray-600">X轴:</span>
            <span className={`font-mono font-semibold ${Math.abs(leftStick.x) > 0.1 ? 'text-blue-600' : 'text-gray-400'}`}>
              {leftStick.x.toFixed(2)}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-gray-600">Y轴:</span>
            <span className={`font-mono font-semibold ${Math.abs(leftStick.y) > 0.1 ? 'text-blue-600' : 'text-gray-400'}`}>
              {leftStick.y.toFixed(2)}
            </span>
          </div>
        </div>

        {/* 按钮状态统计 */}
        <div className="space-y-1">
          <div className="text-xs font-medium text-gray-700 mb-1">按钮状态:</div>
          <div className="flex justify-between text-xs">
            <span className="text-gray-600">按下数量:</span>
            <span className="font-semibold text-blue-600">
              {buttons.filter(b => b > 0.5).length} / {buttons.length}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
