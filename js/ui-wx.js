// etichette meteo condivise tra HUD (ui.js) e scheda zona (ui-panels.js)
import { t } from './i18n.js';

const WX_ICON = { storm: '⛈ ', rain: '🌧 ', drought: '☀ ', heat: '🔥 ' };
export function wxName(type) {
  const key = type === 'rain' ? 'wx.rain' : type === 'drought' ? 'wx.drought' : type === 'heat' ? 'wx.heat' : 'wx.storm';
  return (WX_ICON[type] || WX_ICON.storm) + t(key);
}
