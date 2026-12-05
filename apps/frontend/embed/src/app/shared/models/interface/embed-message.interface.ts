/** postMessage protocol between the host page loader and the widget iframe (contract §5). */

export type WidgetFrameState = 'open' | 'closed';

/** iframe → parent */
export type ChildMessage =
  | { type: 'DIWA_READY'; width: number; height: number }
  | { type: 'DIWA_RESIZE'; state: WidgetFrameState; width: number; height: number }
  | { type: 'DIWA_TOKEN_REQUEST' };

/** parent → iframe */
export type ParentMessage =
  | { type: 'DIWA_TOKEN'; token: string; expiresAt: string }
  | { type: 'DIWA_ERROR'; code: string; message: string }
  | { type: 'DIWA_OPEN' }
  | { type: 'DIWA_CLOSE' };

export type HostCommand = 'open' | 'close';
