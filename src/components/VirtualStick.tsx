import { useRef, useCallback, useEffect, useState } from 'react';

/**
 * 虚拟摇杆组件 Props
 */
export interface VirtualStickProps {
  label: string;                    // 摇杆标签 ('Left' 或 'Right')
  value: { x: number; y: number };  // 当前位置
  onChange: (x: number, y: number) => void;  // 位置变化回调
  sensitivity: number;              // 灵敏度
  size?: number;                    // 摇杆尺寸 (px)
  deadzone?: number;                // 死区大小 (0.0 - 1.0)
}

/**
 * 虚拟摇杆子组件
 * 
 * 使用 SVG 渲染可拖动的摇杆界面
 * 支持鼠标和触摸操作
 * 实现死区逻辑和自动回中功能
 */
export function VirtualStick({
  label,
  value,
  onChange,
  sensitivity,
  size = 120,
  deadzone = 0.1,
}: VirtualStickProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [touchId, setTouchId] = useState<number | null>(null);

  // 计算摇杆的实际半径（外圈半径的一半用于可移动范围）
  const outerRadius = size / 2;
  const innerRadius = size / 6;
  const maxDistance = outerRadius - innerRadius;

  /**
   * 计算摇杆位置并应用死区和范围限制
   */
  const calculatePosition = useCallback((clientX: number, clientY: number) => {
    if (!containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    // 计算相对于中心的偏移
    let deltaX = clientX - centerX;
    let deltaY = clientY - centerY;

    // 计算距离
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

    // 限制在圆形区域内
    if (distance > maxDistance) {
      const angle = Math.atan2(deltaY, deltaX);
      deltaX = Math.cos(angle) * maxDistance;
      deltaY = Math.sin(angle) * maxDistance;
    }

    // 转换为 -1.0 到 1.0 的范围
    let normalizedX = deltaX / maxDistance;
    let normalizedY = deltaY / maxDistance;

    // 应用死区逻辑
    const normalizedDistance = Math.sqrt(normalizedX * normalizedX + normalizedY * normalizedY);
    if (normalizedDistance < deadzone) {
      normalizedX = 0;
      normalizedY = 0;
    } else {
      // 重新映射死区外的值到 0-1 范围
      const scale = (normalizedDistance - deadzone) / (1 - deadzone);
      const angle = Math.atan2(normalizedY, normalizedX);
      normalizedX = Math.cos(angle) * scale;
      normalizedY = Math.sin(angle) * scale;
    }

    // 应用灵敏度
    normalizedX = Math.max(-1, Math.min(1, normalizedX * sensitivity));
    normalizedY = Math.max(-1, Math.min(1, normalizedY * sensitivity));

    onChange(normalizedX, normalizedY);
  }, [maxDistance, deadzone, sensitivity, onChange]);

  /**
   * 重置摇杆到中心位置
   */
  const resetPosition = useCallback(() => {
    onChange(0, 0);
    setIsDragging(false);
    setTouchId(null);
  }, [onChange]);

  /**
   * 鼠标按下事件处理
   */
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
    calculatePosition(e.clientX, e.clientY);
  }, [calculatePosition]);

  /**
   * 鼠标移动事件处理（全局）
   */
  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging) return;
    e.preventDefault();
    calculatePosition(e.clientX, e.clientY);
  }, [isDragging, calculatePosition]);

  /**
   * 鼠标释放事件处理（全局）
   */
  const handleMouseUp = useCallback((e: MouseEvent) => {
    if (!isDragging) return;
    e.preventDefault();
    resetPosition();
  }, [isDragging, resetPosition]);

  /**
   * 触摸开始事件处理
   */
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    const touch = e.touches[0];
    if (touch) {
      setTouchId(touch.identifier);
      setIsDragging(true);
      calculatePosition(touch.clientX, touch.clientY);
    }
  }, [calculatePosition]);

  /**
   * 触摸移动事件处理
   */
  const handleTouchMove = useCallback((e: TouchEvent) => {
    if (touchId === null) return;
    e.preventDefault();
    e.stopPropagation();

    // 找到对应的触摸点
    for (let i = 0; i < e.touches.length; i++) {
      const touch = e.touches[i];
      if (touch.identifier === touchId) {
        calculatePosition(touch.clientX, touch.clientY);
        break;
      }
    }
  }, [touchId, calculatePosition]);

  /**
   * 触摸结束事件处理
   */
  const handleTouchEnd = useCallback((e: TouchEvent) => {
    if (touchId === null) return;
    e.preventDefault();
    e.stopPropagation();

    // 检查是否是当前跟踪的触摸点结束
    let touchEnded = true;
    for (let i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === touchId) {
        touchEnded = false;
        break;
      }
    }

    if (touchEnded) {
      resetPosition();
    }
  }, [touchId, resetPosition]);

  /**
   * 设置全局鼠标事件监听器
   */
  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);

      return () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  /**
   * 设置全局触摸事件监听器
   */
  useEffect(() => {
    if (touchId !== null) {
      window.addEventListener('touchmove', handleTouchMove, { passive: false });
      window.addEventListener('touchend', handleTouchEnd, { passive: false });
      window.addEventListener('touchcancel', handleTouchEnd, { passive: false });

      return () => {
        window.removeEventListener('touchmove', handleTouchMove);
        window.removeEventListener('touchend', handleTouchEnd);
        window.removeEventListener('touchcancel', handleTouchEnd);
      };
    }
  }, [touchId, handleTouchMove, handleTouchEnd]);

  // 计算指示器的实际位置（用于渲染）
  const indicatorX = outerRadius + (value.x * maxDistance);
  const indicatorY = outerRadius + (value.y * maxDistance);

  return (
    <div className="flex flex-col items-center virtual-stick-container">
      <div
        ref={containerRef}
        className="relative select-none touch-none cursor-pointer"
        style={{ width: size, height: size, touchAction: 'none' }}
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="overflow-visible"
        >
          {/* 外圈背景 */}
          <circle
            cx={outerRadius}
            cy={outerRadius}
            r={outerRadius - 2}
            fill="#f3f4f6"
            stroke="#d1d5db"
            strokeWidth="2"
          />

          {/* 死区指示圈 */}
          <circle
            cx={outerRadius}
            cy={outerRadius}
            r={maxDistance * deadzone}
            fill="none"
            stroke="#e5e7eb"
            strokeWidth="1"
            strokeDasharray="4 4"
          />

          {/* 中心十字线 */}
          <line
            x1={outerRadius - 8}
            y1={outerRadius}
            x2={outerRadius + 8}
            y2={outerRadius}
            stroke="#9ca3af"
            strokeWidth="1"
          />
          <line
            x1={outerRadius}
            y1={outerRadius - 8}
            x2={outerRadius}
            y2={outerRadius + 8}
            stroke="#9ca3af"
            strokeWidth="1"
          />

          {/* 摇杆指示器（内圈） */}
          <circle
            cx={indicatorX}
            cy={indicatorY}
            r={innerRadius}
            fill={isDragging ? '#2563eb' : '#3b82f6'}
            stroke="#1e40af"
            strokeWidth="2"
            className="transition-colors duration-150"
          />

          {/* 指示器中心点 */}
          <circle
            cx={indicatorX}
            cy={indicatorY}
            r={3}
            fill="#ffffff"
          />
        </svg>
      </div>

      {/* 标签和轴值显示 */}
      <div className="mt-2 text-center">
        <div className="text-xs text-gray-600 font-medium mb-1">
          {label}
        </div>
        <div className="flex gap-3 justify-center text-xs">
          <span className={`font-mono ${Math.abs(value.x) > 0.1 ? 'text-blue-600 font-semibold' : 'text-gray-400'}`}>
            X: {value.x.toFixed(2)}
          </span>
          <span className={`font-mono ${Math.abs(value.y) > 0.1 ? 'text-blue-600 font-semibold' : 'text-gray-400'}`}>
            Y: {value.y.toFixed(2)}
          </span>
        </div>
      </div>
    </div>
  );
}
