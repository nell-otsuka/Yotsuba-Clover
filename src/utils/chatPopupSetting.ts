const STORAGE_KEY = 'yotsuba_chat_popups';

/** Whether new messages show over the video on this device. On until turned off. */
export function loadChatPopups(storage: Pick<Storage, 'getItem'> = window.localStorage): boolean {
  try {
    return storage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveChatPopups(
  enabled: boolean,
  storage: Pick<Storage, 'setItem'> = window.localStorage,
): void {
  try {
    storage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Private mode can refuse storage
  }
}
