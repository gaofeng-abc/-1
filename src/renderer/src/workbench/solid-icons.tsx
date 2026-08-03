export type SolidIconTone = 'primary' | 'success' | 'danger' | 'muted';

type SolidIconName =
  | 'new'
  | 'open'
  | 'save'
  | 'close'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'search'
  | 'settings'
  | 'panel'
  | 'project'
  | 'build'
  | 'rebuild'
  | 'download'
  | 'reset'
  | 'option'
  | 'debug'
  | 'run'
  | 'stop'
  | 'step'
  | 'ai'
  | 'manual'
  | 'info';

const iconAliases: Record<string, SolidIconName> = {
  'new-file': 'new',
  new: 'new',
  'new-project': 'new',
  'open-file': 'open',
  'open-project': 'open',
  open: 'open',
  save: 'save',
  'save-as': 'save',
  'save-all': 'save',
  'close-file': 'close',
  'close-project': 'close',
  exit: 'close',
  undo: 'undo',
  redo: 'redo',
  cut: 'cut',
  copy: 'copy',
  paste: 'paste',
  find: 'search',
  search: 'search',
  replace: 'search',
  'find-files': 'search',
  settings: 'settings',
  options: 'settings',
  'target-options': 'settings',
  'interface-settings': 'settings',
  'ai-settings': 'settings',
  project: 'project',
  'toggle-project': 'project',
  output: 'panel',
  registers: 'panel',
  memory: 'panel',
  variables: 'panel',
  code: 'panel',
  build: 'build',
  'compile-current-file': 'build',
  'build-project': 'build',
  rebuild: 'rebuild',
  'rebuild-project': 'rebuild',
  validate: 'settings',
  'validate-data': 'settings',
  download: 'download',
  'flash-download': 'download',
  'writer-download': 'download',
  option: 'option',
  'writer-option': 'option',
  'writer-config': 'settings',
  'offline-download': 'download',
  reset: 'reset',
  serial: 'settings',
  debug: 'debug',
  'start-debug': 'debug',
  run: 'run',
  'run-debug': 'run',
  step: 'step',
  'step-over': 'step',
  'step-debug': 'step',
  'step-over-debug': 'step',
  stop: 'stop',
  'stop-debug': 'stop',
  ai: 'ai',
  'open-ai': 'ai',
  'test-mode': 'panel',
  docs: 'manual',
  manual: 'manual',
  about: 'info',
  updates: 'info',
  history: 'panel',
  cascade: 'panel',
  tile: 'panel',
  status: 'panel',
  writer: 'download',
  example: 'new',
  manage: 'settings',
  'add-file': 'new',
  'toggle-status-bar': 'panel',
  'toggle-file-toolbar': 'panel',
  'toggle-build-toolbar': 'panel',
  'debug-window': 'debug'
};

const toneAliases: Record<string, SolidIconTone> = {
  build: 'success',
  'compile-current-file': 'success',
  'build-project': 'success',
  run: 'success',
  'run-debug': 'success',
  download: 'success',
  'flash-download': 'success',
  'writer-download': 'success',
  stop: 'danger',
  'stop-debug': 'danger',
  close: 'danger',
  'close-project': 'danger',
  exit: 'danger'
};

const paths: Record<SolidIconName, string> = {
  new: 'M5 3h10l4 4v14H5V3zm9 1.5V8h3.5L14 4.5zM8 12h8v2H8v-2zm0 4h8v2H8v-2z',
  open: 'M3 7h7l2 2h9l-2 10H5L3 7zm1 4l1.2 7h12.2l1.4-7H4z',
  save: 'M4 3h14l2 2v16H4V3zm3 2v5h10V5H7zm1 11v3h8v-3H8z',
  close: 'M6 5l6 6 6-6 2 2-6 6 6 6-2 2-6-6-6 6-2-2 6-6-6-6 2-2z',
  undo: 'M10 6V3L3 9l7 6v-4h5a4 4 0 010 8H9v2h6a6 6 0 000-12h-5z',
  redo: 'M14 6V3l7 6-7 6v-4H9a4 4 0 000 8h6v2H9A6 6 0 119 9h5z',
  cut: 'M8 3l4 7 4-7h3l-5.5 9.5L19 22h-3l-4-7-4 7H5l5.5-9.5L5 3h3z',
  copy: 'M7 7h11v14H7V7zm-3-4h11v2H6v12H4V3z',
  paste: 'M8 3h8l1 2h3v16H4V5h3l1-2zm1 4v2h6V7H9zm-2 5v2h10v-2H7zm0 4v2h10v-2H7z',
  search: 'M10 4a6 6 0 014.8 9.6l5.3 5.3-1.8 1.8-5.3-5.3A6 6 0 1110 4zm0 2.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
  settings:
    'M13 2l1 3 3 1 3-1 2 4-2 2v3l2 2-2 4-3-1-3 1-1 3H9l-1-3-3-1-3 1-2-4 2-2v-3L0 9l2-4 3 1 3-1 1-3h4zm-2 7a3 3 0 100 6 3 3 0 000-6z',
  panel: 'M3 4h18v16H3V4zm2 3v3h14V7H5zm0 5v6h6v-6H5zm8 0v6h6v-6h-6z',
  project: 'M3 5h7l2 2h9v12H3V5zm2 4v8h14V9H5z',
  build:
    'M5 3l6 6-2 2-2-2-4 4 8 8 4-4-2-2 2-2 6 6-4 4H9L1 15v-4l4-4-2-2 2-2zm9 0h7v7h-3V8l-6 6-2-2 6-6h-2V3z',
  rebuild: 'M12 3a9 9 0 018.5 6h-3A6 6 0 106 15h3l-4.5 5L0 15h3a9 9 0 019-12z',
  download: 'M11 3h2v9h4l-5 6-5-6h4V3zM4 19h16v2H4v-2z',
  reset: 'M12 4a8 8 0 017.4 5H16l4.5 5L24 9h-2.4A10 10 0 1012 22v-2a8 8 0 010-16z',
  option: 'M12 2l2.8 6h6.2l-5 4.2 1.8 6.8L12 15.3 6.2 19l1.8-6.8-5-4.2h6.2L12 2z',
  debug: 'M8 3h8v3h3v3h-3v2h3v3h-3v3h3v3h-3v2H8v-2H5v-3h3v-3H5v-3h3V9H5V6h3V3zm2 5v10h4V8h-4z',
  run: 'M6 4l14 8-14 8V4z',
  stop: 'M6 6h12v12H6V6z',
  step: 'M5 4l9 8-9 8V4zm11 0h3v16h-3V4z',
  ai:
    'M12 3l2 4 4 2-4 2-2 4-2-4-4-2 4-2 2-4zm-6 10l1.2 2.4L10 17l-2.8 1.6L6 21l-1.2-2.4L2 17l2.8-1.6L6 13zm12 0l1.2 2.4L22 17l-2.8 1.6L18 21l-1.2-2.4L14 17l2.8-1.6L18 13z',
  manual: 'M4 4h7a4 4 0 014 4v12a4 4 0 00-4-3H4V4zm9 0h7v13h-7a4 4 0 00-4 3V8a4 4 0 014-4z',
  info: 'M12 2a10 10 0 100 20 10 10 0 000-20zm-1 8h2v8h-2v-8zm0-4h2v2h-2V6z'
};

export function getSolidIconName(iconId: string): SolidIconName {
  return iconAliases[iconId] ?? 'info';
}

export function getSolidIconTone(iconId: string): SolidIconTone {
  return toneAliases[iconId] ?? 'primary';
}

export function SolidIdeIcon({
  iconId,
  size = 18,
  tone,
  className
}: {
  iconId: string;
  size?: number;
  tone?: SolidIconTone;
  className?: string;
}): JSX.Element {
  const name = getSolidIconName(iconId);
  const resolvedTone = tone ?? getSolidIconTone(iconId);

  return (
    <svg
      className={className ? `solid-ide-icon ${className}` : 'solid-ide-icon'}
      data-tone={resolvedTone}
      data-icon={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[name]} />
    </svg>
  );
}
