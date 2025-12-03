import { useState, useEffect } from 'react';
import {
  type VirtualGamepadConfig,
  loadConfig,
  saveConfig,
  resetConfig,
  DEFAULT_CONFIG,
} from '../utils/virtualGamepadConfig';

/**
 * 虚拟手柄配置组件 Props
 */
export interface VirtualGamepadConfigProps {
  onConfigChange: (config: VirtualGamepadConfig) => void;
  className?: string;
}

/**
 * 虚拟手柄配置面板组件
 * 
 * 提供灵敏度、显示位置等配置选项的 UI
 */
export function VirtualGamepadConfig({
  onConfigChange,
  className = '',
}: VirtualGamepadConfigProps) {
  const [config, setConfig] = useState<VirtualGamepadConfig>(() => loadConfig());
  const [isExpanded, setIsExpanded] = useState(false);

  // 初始化时通知父组件配置已加载
  useEffect(() => {
    onConfigChange(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // 只在组件挂载时执行一次

  /**
   * 更新配置并保存
   */
  const updateConfigField = <K extends keyof VirtualGamepadConfig>(
    field: K,
    value: VirtualGamepadConfig[K]
  ) => {
    const newConfig = { ...config, [field]: value };
    setConfig(newConfig);
    saveConfig(newConfig);
    onConfigChange(newConfig);
  };

  /**
   * 重置配置
   */
  const handleReset = () => {
    const defaultConfig = resetConfig();
    setConfig(defaultConfig);
    onConfigChange(defaultConfig);
  };

  return (
    <div className={`bg-white rounded-lg shadow-sm border border-gray-300 ${className}`}>
      {/* 配置面板标题 */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-50 transition rounded-t-lg"
      >
        <div className="flex items-center space-x-2">
          <span className="text-lg">⚙️</span>
          <h3 className="font-bold text-gray-900">虚拟手柄配置</h3>
        </div>
        <svg
          className={`w-5 h-5 text-gray-600 transition-transform ${
            isExpanded ? 'rotate-180' : ''
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </button>

      {/* 配置选项 */}
      {isExpanded && (
        <div className="px-4 pb-4 space-y-4 border-t border-gray-200">
          {/* 摇杆灵敏度 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              摇杆灵敏度
              <span className="ml-2 text-xs text-gray-500">
                ({config.sensitivity.toFixed(1)}x)
              </span>
            </label>
            <div className="flex items-center space-x-3">
              <span className="text-xs text-gray-500">0.5x</span>
              <input
                type="range"
                min="0.5"
                max="2.0"
                step="0.1"
                value={config.sensitivity}
                onChange={(e) =>
                  updateConfigField('sensitivity', parseFloat(e.target.value))
                }
                className="flex-1 h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer slider"
              />
              <span className="text-xs text-gray-500">2.0x</span>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              调整摇杆的响应灵敏度，数值越大移动越快
            </p>
          </div>

          {/* 显示位置 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              显示位置
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['left', 'right', 'bottom'] as const).map((position) => (
                <button
                  key={position}
                  onClick={() => updateConfigField('position', position)}
                  className={`px-3 py-2 text-sm rounded-md border-2 transition ${
                    config.position === position
                      ? 'border-blue-500 bg-blue-50 text-blue-700 font-semibold'
                      : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                  }`}
                >
                  {position === 'left' && '左侧'}
                  {position === 'right' && '右侧'}
                  {position === 'bottom' && '底部'}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              选择虚拟手柄在界面中的显示位置
            </p>
          </div>

          {/* 尺寸选择 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              手柄尺寸
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['small', 'medium', 'large'] as const).map((size) => (
                <button
                  key={size}
                  onClick={() => updateConfigField('size', size)}
                  className={`px-3 py-2 text-sm rounded-md border-2 transition ${
                    config.size === size
                      ? 'border-blue-500 bg-blue-50 text-blue-700 font-semibold'
                      : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                  }`}
                >
                  {size === 'small' && '小'}
                  {size === 'medium' && '中'}
                  {size === 'large' && '大'}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              调整虚拟手柄的显示尺寸
            </p>
          </div>

          {/* 主题选择 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              主题
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['light', 'dark', 'high-contrast'] as const).map((theme) => (
                <button
                  key={theme}
                  onClick={() => updateConfigField('theme', theme)}
                  className={`px-3 py-2 text-sm rounded-md border-2 transition ${
                    config.theme === theme
                      ? 'border-blue-500 bg-blue-50 text-blue-700 font-semibold'
                      : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                  }`}
                >
                  {theme === 'light' && '浅色'}
                  {theme === 'dark' && '深色'}
                  {theme === 'high-contrast' && '高对比'}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              选择虚拟手柄的视觉主题
            </p>
          </div>

          {/* 重置按钮 */}
          <div className="pt-3 border-t border-gray-200">
            <button
              onClick={handleReset}
              className="w-full px-4 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-300 rounded-md hover:bg-red-100 transition"
            >
              🔄 重置为默认配置
            </button>
            <p className="mt-2 text-xs text-gray-500 text-center">
              将所有配置恢复为默认值
            </p>
          </div>

          {/* 配置信息 */}
          <div className="pt-3 border-t border-gray-200">
            <div className="text-xs text-gray-500 space-y-1">
              <div className="flex justify-between">
                <span>配置版本:</span>
                <span className="font-mono">{config.version}</span>
              </div>
              <div className="flex justify-between">
                <span>存储位置:</span>
                <span className="font-mono">localStorage</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
