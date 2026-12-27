/**
 * The watch party sync rules of the official Syncplay client, ported from its
 * `_changePlayerStateAccordingToGlobalState`. The room follows its slowest player: anyone
 * ahead plays slower until caught up, and jumps back when far ahead. Nobody speeds up, as
 * in a normal (unmanaged) Syncplay room. Times are in seconds.
 */
export const SYNC_RULES = {
  /** Ahead by more than this: play at `slowdownRate`. */
  slowdownThreshold: 1.5,
  /** Back to normal speed once less than this ahead. */
  slowdownResetThreshold: 0.1,
  slowdownRate: 0.95,
  /** Ahead by more than this: jump back to the room. */
  rewindThreshold: 4,
} as const;

export type PlayerCommand =
  | { kind: 'seek'; position: number }
  | { kind: 'paused'; paused: boolean }
  | { kind: 'rate'; rate: number };

export interface PlayState {
  position: number;
  paused: boolean;
}

export class SyncClient {
  private playerPosition = 0;
  private playerPaused = true;
  private playerRate = 1;
  private lastPlayerUpdate: number | null = null;
  private globalPosition = 0;
  private globalPaused = true;
  private lastGlobalUpdate: number | null = null;
  private speedChanged = false;

  constructor(
    private readonly username: () => string,
    private readonly now: () => number,
  ) {}

  /** What the player last reported, already corrected for the delay of the report. */
  updatePlayer(position: number, paused: boolean) {
    this.playerPosition = position;
    this.playerPaused = paused;
    this.lastPlayerUpdate = this.now();
  }

  getPlayerPosition(): number {
    if (this.lastPlayerUpdate === null)
      return this.lastGlobalUpdate === null ? 0 : this.getGlobalPosition();
    if (this.playerPaused) return this.playerPosition;
    return this.playerPosition + (this.now() - this.lastPlayerUpdate) * this.playerRate;
  }

  getPlayerPaused(): boolean {
    if (this.lastPlayerUpdate === null)
      return this.lastGlobalUpdate === null ? true : this.globalPaused;
    return this.playerPaused;
  }

  getPlayerRate(): number {
    return this.playerRate;
  }

  getGlobalPosition(): number {
    if (this.lastGlobalUpdate === null) return 0;
    if (this.globalPaused) return this.globalPosition;
    return this.globalPosition + (this.now() - this.lastGlobalUpdate);
  }

  /** Our state for the room, or null before the room has told us its own. */
  localState(): PlayState | null {
    if (this.lastGlobalUpdate === null) return null;
    return { position: this.getPlayerPosition(), paused: this.getPlayerPaused() };
  }

  /** Alone in a new room: the room starts from where our player is. */
  startRoom() {
    this.globalPosition = this.getPlayerPosition();
    this.globalPaused = this.getPlayerPaused();
    this.lastGlobalUpdate = this.now();
  }

  /** Applies the room's state and returns what the player must do to follow it. */
  updateGlobalState(
    position: number,
    paused: boolean,
    doSeek: boolean,
    setBy: string | null,
    messageAge: number,
  ): PlayerCommand[] {
    if (!paused) position += messageAge;
    const commands: PlayerCommand[] = [];
    const bySelf = setBy === this.username();
    const prevGlobalPaused = this.lastGlobalUpdate === null ? true : this.globalPaused;
    const pauseChanged = paused !== prevGlobalPaused || paused !== this.getPlayerPaused();
    const diff = this.getPlayerPosition() - position;
    const firstUpdate = this.lastGlobalUpdate === null;
    this.globalPosition = position;
    this.globalPaused = paused;
    this.lastGlobalUpdate = this.now();

    if (firstUpdate) {
      this.seek(commands, position);
      this.resetSpeed(commands);
      this.setPaused(commands, paused);
      return commands;
    }

    let currentDiff = this.applySeekOrRewind(commands, position, diff, doSeek, bySelf);
    currentDiff = this.applyPauseState(commands, paused, pauseChanged, bySelf, currentDiff);
    if (!doSeek && !paused) this.adjustSpeed(commands, currentDiff, bySelf);
    return commands;
  }

  private applySeekOrRewind(
    commands: PlayerCommand[],
    position: number,
    diff: number,
    doSeek: boolean,
    bySelf: boolean
  ): number {
    const needsSeek = !bySelf && (doSeek || diff > SYNC_RULES.rewindThreshold);
    if (needsSeek) {
      this.seek(commands, position);
      this.resetSpeed(commands);
      return 0;
    }
    if (doSeek) {
      this.resetSpeed(commands);
      return 0;
    }
    return diff;
  }

  private applyPauseState(
    commands: PlayerCommand[],
    paused: boolean,
    pauseChanged: boolean,
    bySelf: boolean,
    currentDiff: number
  ): number {
    if (!pauseChanged) {
      if (paused) this.resetSpeed(commands);
      return currentDiff;
    }
    // Pausing also lines everyone up on the room position
    let nextDiff = currentDiff;
    if (paused && !bySelf) {
      this.seek(commands, this.getGlobalPosition());
      nextDiff = 0;
    }
    if (paused) this.resetSpeed(commands);
    this.setPaused(commands, paused);
    return nextDiff;
  }

  private adjustSpeed(commands: PlayerCommand[], diff: number, bySelf: boolean) {
    if (diff > SYNC_RULES.slowdownThreshold && !this.speedChanged) {
      if (bySelf) return;
      this.setRate(commands, SYNC_RULES.slowdownRate);
      this.speedChanged = true;
    } else if (this.speedChanged && diff < SYNC_RULES.slowdownResetThreshold) {
      this.setRate(commands, 1);
      this.speedChanged = false;
    }
  }

  private resetSpeed(commands: PlayerCommand[]) {
    if (!this.speedChanged) return;
    this.setRate(commands, 1);
    this.speedChanged = false;
  }

  // The player follows these commands; until its next report, assume it did.

  private seek(commands: PlayerCommand[], position: number) {
    commands.push({ kind: 'seek', position });
    this.playerPosition = position;
    if (this.lastPlayerUpdate !== null) this.lastPlayerUpdate = this.now();
  }

  private setPaused(commands: PlayerCommand[], paused: boolean) {
    commands.push({ kind: 'paused', paused });
    if (this.lastPlayerUpdate !== null) {
      this.playerPosition = this.getPlayerPosition();
      this.lastPlayerUpdate = this.now();
    }
    this.playerPaused = paused;
  }

  private setRate(commands: PlayerCommand[], rate: number) {
    commands.push({ kind: 'rate', rate });
    if (this.lastPlayerUpdate !== null) {
      this.playerPosition = this.getPlayerPosition();
      this.lastPlayerUpdate = this.now();
    }
    this.playerRate = rate;
  }
}
