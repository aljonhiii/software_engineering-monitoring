/**
 * Machine service abstraction.
 * Simulates the ESP32-controlled Shoe Care Station (presentation prototype mode).
 * In production, this would use HTTP/MQTT to talk to the ESP32.
 *
 * Hardware safety interlocks the simulation follows:
 * - Only one lane runs at a time; Disinfectant (Pump S) always runs before Deodorizer (Pump D).
 * - Spray stops completely (short clearance pause) before the optional Dryer runs.
 * - The electronic door latch stays locked until the cycle completes.
 */

import { CleaningService, CycleStage, MachineStatus, ServiceAddon } from '../types';
import { AppConfig, DRYER_ADDON_ID, sortServicesForCycle } from '../constants';

const PREPARING_SECONDS = 8;
const CLEARANCE_SECONDS = 6;

/** Build the stage list for the customer's actual selections. */
export function buildCycleStages(services: CleaningService[], addons: ServiceAddon[]): CycleStage[] {
  const stages: CycleStage[] = [
    {
      state: 'preparing',
      label: 'Preparing',
      detail: 'Door electronically locked · ESP32 self-check',
      durationSeconds: PREPARING_SECONDS,
      lane: null,
    },
  ];

  for (const service of sortServicesForCycle(services)) {
    if (service.id === 'disinfectant') {
      stages.push({
        state: 'disinfecting',
        label: 'Disinfecting',
        detail: 'Blue fine mist · Pump S active',
        durationSeconds: service.durationMinutes * 60,
        lane: 'S',
      });
    } else if (service.id === 'deodorizer') {
      stages.push({
        state: 'deodorizing',
        label: 'Deodorizing',
        detail: 'Green fine mist · Pump D active',
        durationSeconds: service.durationMinutes * 60,
        lane: 'D',
      });
    }
  }

  const dryer = addons.find((a) => a.id === DRYER_ADDON_ID);
  if (dryer) {
    stages.push({
      state: 'clearance',
      label: 'Spray Stopped',
      detail: 'Safety interlock pause before drying',
      durationSeconds: CLEARANCE_SECONDS,
      lane: null,
    });
    stages.push({
      state: 'drying',
      label: 'Warm-Air Drying',
      detail: 'DC fan + warm-air heater active',
      durationSeconds: (dryer.durationMinutes ?? 2) * 60,
      lane: 'dryer',
    });
  }

  return stages;
}

/** Total seconds of a stage plan */
export function getCycleSeconds(stages: CycleStage[]): number {
  return stages.reduce((sum, s) => sum + s.durationSeconds, 0);
}

/**
 * Start a simulated cleaning session that walks through the given stages.
 * Calls onUpdate every tick with machine status. Returns a cleanup function.
 */
export function startCleaningSession(
  stages: CycleStage[],
  onUpdate: (status: MachineStatus) => void,
  onComplete: () => void
): () => void {
  const totalMs = Math.max(1, getCycleSeconds(stages)) * 1000;
  const startTime = Date.now();
  let isRunning = true;

  const tick = () => {
    if (!isRunning) return;

    const elapsed = Math.min(Date.now() - startTime, totalMs);
    const progress = (elapsed / totalMs) * 100;

    let cursor = 0;
    let stage = stages[stages.length - 1];
    for (const s of stages) {
      if (elapsed < (cursor + s.durationSeconds) * 1000) {
        stage = s;
        break;
      }
      cursor += s.durationSeconds;
    }

    const done = elapsed >= totalMs;
    onUpdate({
      state: done ? 'completed' : stage.state,
      progressPercent: Math.round(progress),
      currentStep: done ? 'Cycle complete · door unlocked' : stage.label,
      stageDetail: done ? 'Electronic door latch unlocked' : stage.detail,
      activeLane: done ? null : stage.lane,
      estimatedTimeRemaining: Math.ceil((totalMs - elapsed) / 1000),
    });

    if (done) {
      isRunning = false;
      clearInterval(interval);
      onComplete();
    }
  };

  const interval = setInterval(tick, AppConfig.simulatedMachineUpdateInterval);
  tick();

  return () => {
    isRunning = false;
    clearInterval(interval);
  };
}

/**
 * Get the initial idle machine status.
 */
export function getIdleStatus(): MachineStatus {
  return {
    state: 'idle',
    progressPercent: 0,
    currentStep: 'Ready',
    estimatedTimeRemaining: 0,
    activeLane: null,
  };
}
