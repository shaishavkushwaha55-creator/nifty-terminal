// The brokers that MAARG speaks to (0.57.0). One more: its file, its entry here, and its entry in src/live/brokers.ts.
import type { BrokerId, BrokerInfo } from './types';
import { UPSTOX } from './upstox';
import { ZERODHA } from './zerodha';
export const BROKERS: Record<BrokerId, BrokerInfo> = { zerodha: ZERODHA, upstox: UPSTOX };
