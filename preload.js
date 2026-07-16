'use strict';

/**
 * Preload script — runs in a privileged context before the renderer page loads.
 * Exposes a minimal, safe API to the renderer via contextBridge.
 * No Node.js APIs are exposed directly.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bobAPI', {
  /**
   * Send a message to Bob Shell.
   * @param {string} message   - The user's message
   * @param {'ask'|'plan'} mode
   * @param {Array<{role:string,content:string}>} history - Conversation history
   * @returns {Promise<{ok:boolean, response?:string, error?:string}>}
   */
  send: (message, mode, history) =>
    ipcRenderer.invoke('bob:send', { message, mode, history }),

  /**
   * Register a handler for streaming stdout chunks from Bob Shell.
   * The callback is called once per chunk as Bob writes to stdout.
   * Returns an unsubscribe function to clean up the listener.
   * @param {(chunk: string) => void} callback
   * @returns {() => void} unsubscribe
   */
  onChunk: (callback) => {
    const handler = (_event, chunk) => callback(chunk);
    ipcRenderer.on('bob:chunk', handler);
    return () => ipcRenderer.removeListener('bob:chunk', handler);
  },

  /**
   * Ping Bob Shell to verify it is installed and accessible.
   * @returns {Promise<{ok:boolean, version:string}>}
   */
  ping: () => ipcRenderer.invoke('bob:ping'),

  /**
   * Open a URL in the system default browser.
   * @param {string} url
   */
  openExternal: (url) => ipcRenderer.send('open-external', url),
});
