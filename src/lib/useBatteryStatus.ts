import { useEffect, useState } from 'react';

interface BatteryManagerLike extends EventTarget {
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
  level: number;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

export type BatteryPowerAdvisory = 'plugged-in' | 'healthy' | 'moderate' | 'low-power' | 'unavailable';

export interface BatteryStatusState {
  supported: boolean;
  loading: boolean;
  level: number | null; // 0..100 integer percentage
  charging: boolean;
  chargingTime: number | null; // seconds, null if unknown/Infinity
  dischargingTime: number | null; // seconds, null if unknown/Infinity
  powerAdvisory: BatteryPowerAdvisory;
  advisoryLabel: string;
  advisoryDetail: string;
}

export function formatBatteryDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 1) return '<1m';
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

function buildSnapshot(battery: BatteryManagerLike): BatteryStatusState {
  const level = Math.max(0, Math.min(100, Math.round(battery.level * 100)));
  const charging = Boolean(battery.charging);
  const chargingTime =
    Number.isFinite(battery.chargingTime) && battery.chargingTime > 0
      ? battery.chargingTime
      : null;
  const dischargingTime =
    Number.isFinite(battery.dischargingTime) && battery.dischargingTime > 0
      ? battery.dischargingTime
      : null;

  let powerAdvisory: BatteryPowerAdvisory = 'healthy';
  let advisoryLabel = 'Optimal for Local AI';
  let advisoryDetail =
    'Battery headroom is healthy for on-device WebGPU inference and offline sessions.';

  if (charging) {
    powerAdvisory = 'plugged-in';
    advisoryLabel = level >= 99 ? 'Fully Charged · AC Power' : 'Charging · AC Power';
    advisoryDetail =
      'Connected to external power—ideal for downloading ONNX weights and running WebGPU local models continuously.';
  } else if (level <= 20) {
    powerAdvisory = 'low-power';
    advisoryLabel = 'Low Battery · Conserve Power';
    advisoryDetail =
      'Local WebGPU inference uses higher GPU power. Consider plugging in or switching to Cloud-First mode until charged.';
  } else if (level <= 45) {
    powerAdvisory = 'moderate';
    advisoryLabel = 'Moderate Battery';
    advisoryDetail =
      'Good for Hybrid AI or short offline sessions. Keep an eye on drain during extended local code generation.';
  }

  return {
    supported: true,
    loading: false,
    level,
    charging,
    chargingTime,
    dischargingTime,
    powerAdvisory,
    advisoryLabel,
    advisoryDetail,
  };
}

const INITIAL_STATE: BatteryStatusState = {
  supported: false,
  loading: true,
  level: null,
  charging: false,
  chargingTime: null,
  dischargingTime: null,
  powerAdvisory: 'unavailable',
  advisoryLabel: 'Checking battery...',
  advisoryDetail: 'Querying device power telemetry via the browser Battery Status API.',
};

const UNSUPPORTED_STATE: BatteryStatusState = {
  supported: false,
  loading: false,
  level: null,
  charging: false,
  chargingTime: null,
  dischargingTime: null,
  powerAdvisory: 'unavailable',
  advisoryLabel: 'Battery API Unavailable',
  advisoryDetail:
    'This browser or desktop environment restricts navigator.getBattery(). Use Chromium-based desktop or Android browsers for live battery telemetry.',
};

export function useBatteryStatus(): BatteryStatusState {
  const [status, setStatus] = useState<BatteryStatusState>(INITIAL_STATE);

  useEffect(() => {
    let mounted = true;
    let batteryRef: BatteryManagerLike | null = null;
    const nav = navigator as NavigatorWithBattery;

    if (typeof nav.getBattery !== 'function') {
      setStatus(UNSUPPORTED_STATE);
      return;
    }

    const handleChange = () => {
      if (!mounted || !batteryRef) return;
      setStatus(buildSnapshot(batteryRef));
    };

    nav
      .getBattery()
      .then((battery) => {
        if (!mounted) return;
        batteryRef = battery;
        setStatus(buildSnapshot(battery));
        battery.addEventListener('levelchange', handleChange);
        battery.addEventListener('chargingchange', handleChange);
        battery.addEventListener('chargingtimechange', handleChange);
        battery.addEventListener('dischargingtimechange', handleChange);
      })
      .catch(() => {
        if (mounted) setStatus(UNSUPPORTED_STATE);
      });

    return () => {
      mounted = false;
      if (batteryRef) {
        batteryRef.removeEventListener('levelchange', handleChange);
        batteryRef.removeEventListener('chargingchange', handleChange);
        batteryRef.removeEventListener('chargingtimechange', handleChange);
        batteryRef.removeEventListener('dischargingtimechange', handleChange);
      }
    };
  }, []);

  return status;
}
