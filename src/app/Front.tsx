import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
/** Puts a window or a list on the part of the page that is on the screen: the chart in full screen, or the page (0.32.0). A list drawn inside
 *  a bar that scrolls would be cut off by it, and a window outside a full-screen chart would not be seen at all. */
export const Front = ({ children }: { children: ReactNode }) => createPortal(children, document.fullscreenElement ?? document.body);
