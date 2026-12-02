import { Menu, Tray } from 'electron';
import { getAppIcon } from './platform/app-icon';

export interface TrayHandlers {
  toggleVisible: () => boolean;
  toggleAlwaysOnTop: () => boolean;
  resetPosition: () => void;
  openPanel: () => void;
  openDailyReport: () => void;
  quit: () => void;
}

export interface TrayController {
  tray: Tray;
  setAlwaysOnTop: (val: boolean) => void;
}

export function createAppTray(
  handlers: TrayHandlers,
  initialAlwaysOnTop = true
): TrayController {
  const tray = new Tray(getAppIcon());
  tray.setToolTip('Antigravity 星空猫娘数据中心');

  let alwaysOnTop = initialAlwaysOnTop;

  const rebuildMenu = () => {
    const menu = Menu.buildFromTemplate([
      {
        label: '📊 打开数据中心',
        click: () => handlers.openPanel()
      },
      {
        label: '📰 查看昨日日报',
        click: () => handlers.openDailyReport()
      },
      { type: 'separator' },
      {
        label: '显示 / 隐藏桌面猫娘',
        click: () => handlers.toggleVisible()
      },
      {
        label: alwaysOnTop ? '✓ 窗口置顶' : '窗口置顶',
        click: () => {
          alwaysOnTop = handlers.toggleAlwaysOnTop();
          rebuildMenu();
        }
      },
      {
        label: '找回猫娘（重置到右下角）',
        click: () => handlers.resetPosition()
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => handlers.quit()
      }
    ]);
    tray.setContextMenu(menu);
  };

  rebuildMenu();
  tray.on('click', () => handlers.toggleVisible());
  return {
    tray,
    setAlwaysOnTop: (val: boolean) => {
      if (alwaysOnTop === val) return;
      alwaysOnTop = val;
      rebuildMenu();
    }
  };
}
