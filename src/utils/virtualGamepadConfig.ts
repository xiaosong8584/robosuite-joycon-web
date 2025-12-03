/**
 * 虚拟手柄配置管理工具
 * 
 * 提供配置的保存、加载和重置功能
 */

/**
 * 虚拟手柄配置接口
 */
export interface VirtualGamepadConfig {
  version: string;                                    // 配置版本
  sensitivity: number;                                // 摇杆灵敏度 (0.5 - 2.0)
  position: 'left' | 'right' | 'bottom';             // 显示位置
  size: 'small' | 'medium' | 'large';                // 尺寸
  theme: 'light' | 'dark' | 'high-contrast';         // 主题
  keyboardMapping?: Record<string, number>;           // 键盘映射（可选）
}

/**
 * 默认配置
 */
export const DEFAULT_CONFIG: VirtualGamepadConfig = {
  version: '1.0.0',
  sensitivity: 1.0,
  position: 'right',
  size: 'medium',
  theme: 'light',
};

/**
 * localStorage 键名
 */
const STORAGE_KEY = 'virtual-gamepad-config';

/**
 * 保存配置到 localStorage
 */
export function saveConfig(config: VirtualGamepadConfig): void {
  try {
    const configJson = JSON.stringify(config);
    localStorage.setItem(STORAGE_KEY, configJson);
  } catch (error) {
    console.error('保存虚拟手柄配置失败:', error);
  }
}

/**
 * 从 localStorage 加载配置
 * 如果加载失败或配置不存在，返回默认配置
 */
export function loadConfig(): VirtualGamepadConfig {
  try {
    const configJson = localStorage.getItem(STORAGE_KEY);
    if (!configJson) {
      return { ...DEFAULT_CONFIG };
    }
    
    const config = JSON.parse(configJson) as VirtualGamepadConfig;
    
    // 验证配置有效性
    if (!isValidConfig(config)) {
      console.warn('配置无效，使用默认配置');
      return { ...DEFAULT_CONFIG };
    }
    
    return config;
  } catch (error) {
    console.error('加载虚拟手柄配置失败:', error);
    return { ...DEFAULT_CONFIG };
  }
}

/**
 * 重置配置为默认值
 */
export function resetConfig(): VirtualGamepadConfig {
  const config = { ...DEFAULT_CONFIG };
  saveConfig(config);
  return config;
}

/**
 * 验证配置有效性
 */
function isValidConfig(config: VirtualGamepadConfig): boolean {
  if (!config || typeof config !== 'object') {
    return false;
  }
  
  // 验证灵敏度范围
  if (typeof config.sensitivity !== 'number' || 
      config.sensitivity < 0.5 || 
      config.sensitivity > 2.0) {
    return false;
  }
  
  // 验证位置选项
  if (!['left', 'right', 'bottom'].includes(config.position)) {
    return false;
  }
  
  // 验证尺寸选项
  if (!['small', 'medium', 'large'].includes(config.size)) {
    return false;
  }
  
  // 验证主题选项
  if (!['light', 'dark', 'high-contrast'].includes(config.theme)) {
    return false;
  }
  
  return true;
}

/**
 * 更新配置的部分字段
 */
export function updateConfig(
  partialConfig: Partial<VirtualGamepadConfig>
): VirtualGamepadConfig {
  const currentConfig = loadConfig();
  const newConfig = { ...currentConfig, ...partialConfig };
  
  if (isValidConfig(newConfig)) {
    saveConfig(newConfig);
    return newConfig;
  }
  
  console.error('配置更新失败：无效的配置值');
  return currentConfig;
}
