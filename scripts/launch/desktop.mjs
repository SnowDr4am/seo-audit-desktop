// Why the Scanner window could not open on this machine, told in terms the user can act on. The window always
// runs with Electron's sandbox: where the system does not allow it, Scanner opens in the browser instead of the
// sandbox being switched off.

// A Linux session without X11 or Wayland has nowhere to put a window.
export function graphicalSession(env = process.env, platform = process.platform) {
  return platform !== 'linux' || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
}

export function diagnoseDesktop(log, electron = '') {
  const sandbox = electron.replace(/[^/\\]+$/, 'chrome-sandbox');
  if (
    /No usable sandbox|SUID sandbox helper binary|setuid_sandbox|Failed to move to new namespace|zygote_host_impl_linux/i.test(
      log,
    )
  ) {
    return [
      'Система не даёт окну Scanner включить песочницу Electron (изоляцию страниц).',
      'Так бывает в Ubuntu 24.04+ и других системах, где непривилегированным программам запрещены user namespaces.',
      'Выключать песочницу launcher не будет. Чтобы окно работало, администратор может один раз выполнить:',
      `  sudo chown root:root "${sandbox}" && sudo chmod 4755 "${sandbox}"`,
      '(после переустановки зависимостей команду нужно повторить). Пока — Scanner в браузере.',
    ];
  }
  if (/Running as root without --no-sandbox/i.test(log)) {
    return [
      'Окно Scanner не запускается от имени root. Запустите launcher обычным пользователем. Пока — Scanner в браузере.',
    ];
  }
  const library = log.match(/error while loading shared libraries: (\S+?):/)?.[1];
  if (library) {
    return [
      `Для окна Scanner в системе не хватает библиотеки ${library}.`,
      'Это часть обычного рабочего стола (GTK, NSS, ALSA). Установите её пакетным менеджером системы. Пока — Scanner в браузере.',
    ];
  }
  if (
    /Missing X server|cannot open display|Failed to connect to the display|wayland.*(fail|cannot)/i.test(
      log,
    )
  ) {
    return [
      'Окну Scanner негде открыться: нет графического сеанса (X11 или Wayland). Пока — Scanner в браузере.',
    ];
  }
  return ['Окно приложения не открылось. Пока — Scanner в браузере.'];
}
