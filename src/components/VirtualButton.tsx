import { useCallback, useState } from 'react';

/**
 * 虚拟按钮组件 Props
 */
export interface VirtualButtonProps {
  label: string;                    // 按钮标签
  pressed: boolean;                 // 是否按下
  onPress: () => void;              // 按下回调
  onRelease: () => void;            // 释放回调
  variant?: 'primary' | 'secondary' | 'shoulder';  // 按钮样式
  size?: 'small' | 'medium' | 'large';  // 按钮尺寸
  disabled?: boolean;               // 是否禁用
}

/**
 * 虚拟按钮子组件
 * 
 * 渲染可交互的虚拟按钮
 * 支持鼠标和触摸操作
 * 提供视觉反馈和状态管理
 */
export function VirtualButton({
  label,
  pressed,
  onPress,
  onRelease,
  variant = 'primary',
  size = 'medium',
  disabled = false,
}: VirtualButtonProps) {
  const [touchId, setTouchId] = useState<number | null>(null);

  /**
   * 获取按钮尺寸类名
   */
  const getSizeClass = useCallback(() => {
    switch (size) {
      case 'small':
        return 'w-10 h-10 text-xs';
      case 'large':
        return 'w-16 h-16 text-lg';
      case 'medium':
      default:
        return 'w-12 h-12 text-sm';
    }
  }, [size]);

  /**
   * 获取按钮样式类名
   */
  const getVariantClass = useCallback(() => {
    if (disabled) {
      return 'bg-gray-100 text-gray-400 cursor-not-allowed opacity-50';
    }

    const baseClass = 'transition-all duration-150';

    switch (variant) {
      case 'primary':
        return pressed
          ? `${baseClass} bg-blue-500 text-white shadow-inner`
          : `${baseClass} bg-gray-200 text-gray-800 shadow-md hover:bg-gray-300`;
      case 'secondary':
        return pressed
          ? `${baseClass} bg-green-500 text-white shadow-inner`
          : `${baseClass} bg-gray-200 text-gray-800 shadow-md hover:bg-gray-300`;
      case 'shoulder':
        return pressed
          ? `${baseClass} bg-purple-500 text-white shadow-inner`
          : `${baseClass} bg-gray-200 text-gray-800 shadow-md hover:bg-gray-300`;
      default:
        return pressed
          ? `${baseClass} bg-blue-500 text-white shadow-inner`
          : `${baseClass} bg-gray-200 text-gray-800 shadow-md hover:bg-gray-300`;
    }
  }, [variant, pressed, disabled]);

  /**
   * 鼠标按下事件处理
   */
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (disabled) return;
    
    e.preventDefault();
    e.stopPropagation();
    onPress();
  }, [disabled, onPress]);

  /**
   * 鼠标释放事件处理
   */
  const handleMouseUp = useCallback((e: React.MouseEvent) => {
    if (disabled) return;
    
    e.preventDefault();
    e.stopPropagation();
    onRelease();
  }, [disabled, onRelease]);

  /**
   * 鼠标离开事件处理（确保按钮释放）
   */
  const handleMouseLeave = useCallback((e: React.MouseEvent) => {
    if (disabled) return;
    
    e.preventDefault();
    e.stopPropagation();
    
    // 如果按钮当前是按下状态，释放它
    if (pressed) {
      onRelease();
    }
  }, [disabled, pressed, onRelease]);

  /**
   * 触摸开始事件处理
   */
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (disabled) return;
    
    e.preventDefault();
    e.stopPropagation();
    
    const touch = e.touches[0];
    if (touch) {
      setTouchId(touch.identifier);
      onPress();
    }
  }, [disabled, onPress]);

  /**
   * 触摸结束事件处理
   */
  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (disabled) return;
    
    e.preventDefault();
    e.stopPropagation();
    
    // 检查是否是当前跟踪的触摸点结束
    if (touchId !== null) {
      let touchEnded = true;
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === touchId) {
          touchEnded = false;
          break;
        }
      }

      if (touchEnded) {
        setTouchId(null);
        onRelease();
      }
    }
  }, [disabled, touchId, onRelease]);

  /**
   * 触摸取消事件处理
   */
  const handleTouchCancel = useCallback((e: React.TouchEvent) => {
    if (disabled) return;
    
    e.preventDefault();
    e.stopPropagation();
    
    setTouchId(null);
    onRelease();
  }, [disabled, onRelease]);

  return (
    <button
      type="button"
      className={`
        ${getSizeClass()}
        ${getVariantClass()}
        rounded-lg
        font-bold
        select-none
        touch-none
        flex
        items-center
        justify-center
        border-2
        ${pressed ? 'border-gray-400' : 'border-gray-300'}
        ${disabled ? '' : 'active:scale-95'}
      `}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      disabled={disabled}
      aria-label={`${label} button`}
      aria-pressed={pressed}
      role="button"
    >
      {label}
    </button>
  );
}
