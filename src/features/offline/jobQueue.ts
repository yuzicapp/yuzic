/**
 * Drains the persisted download-job queue.
 *
 * Split out of DownloadContext so the parts that are easy to get subtly wrong
 * — reentrancy, the rerun window, and not letting one bad job wedge the queue
 * — can be exercised without a filesystem or a React tree.
 */

/**
 * A track's transfer was paused, because the app left the foreground, with
 * its progress saved. Its job is not done and has not failed: it stays queued
 * for the next run, which continues from those bytes.
 */
export class DownloadPausedError extends Error {
  constructor() {
    super('Download paused');
    this.name = 'DownloadPausedError';
  }
}

export type QueueJob<TTrack> = {
  id: string;
  tracks: TTrack[];
  collectionId?: string;
  /** Failed runs so far; absent on a job that has never failed. */
  attempts?: number;
};

export type JobRunDeps<TTrack, TJob extends QueueJob<TTrack>> = {
  /** Read live each pass, so jobs enqueued mid-run are picked up. */
  getJobs: () => TJob[];
  downloadTrack: (track: TTrack, collectionId?: string) => Promise<unknown>;
  /** Every track landed; the job is done and should leave the queue. */
  onJobComplete: (job: TJob) => void;
  /** A track failed and the job has attempts left; keep it for the next run. */
  onJobRescheduled: (job: TJob, attempts: number) => void;
  /** A track failed and the job is out of attempts; drop it. */
  onJobDropped: (job: TJob, attempts: number) => void;
  /** Setup before a pass — directory creation, staging cleanup. */
  prepare?: () => Promise<void>;
  concurrency: number;
  maxAttempts: number;
  /**
   * How many times a failing track is retried inside a single pass before the
   * job it belongs to is given up on for that pass.
   *
   * A dropped connection is not the same fault as a dead link, and the queue
   * used to treat them identically: one rejected track failed the whole job,
   * which then sat until something external — an app foreground, a change of
   * network — happened to run the queue again. On a connection that is flaky
   * rather than absent, that is a download that simply stops, which is the
   * failure every other client in this space is known for.
   */
  trackRetries?: number;
  /** Backoff before retry `attempt` (0-based). Injectable so tests don't wait. */
  retryDelayMs?: (attempt: number) => number;
  /** Defaults to setTimeout; injectable for the same reason. */
  delay?: (ms: number) => Promise<void>;
};

const DEFAULT_TRACK_RETRIES = 3;

/** 1s, 2s, 4s — long enough for a handover to finish, short enough to feel
 *  like the download simply carried on. */
const defaultRetryDelayMs = (attempt: number) => 1000 * 2 ** attempt;

const defaultDelay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

type DownloadJobRunner<TTrack, TJob extends QueueJob<TTrack>> = {
  run: (deps: JobRunDeps<TTrack, TJob>) => Promise<void>;
  /** True while a pass is draining. Callers use it to avoid tidying up files a
   * running pass is still writing. */
  isRunning: () => boolean;
};

export function createDownloadJobRunner<
  TTrack,
  TJob extends QueueJob<TTrack>,
>(): DownloadJobRunner<TTrack, TJob> {
  let inFlight: Promise<void> | null = null;
  let rerunRequested = false;

  async function drain(deps: JobRunDeps<TTrack, TJob>): Promise<void> {
    await deps.prepare?.();

    // A job that keeps failing (dead link, deleted track, server outage) must
    // not wedge every other queued download behind it — skip it for the rest
    // of this run rather than stopping the queue. It stays persisted with an
    // attempt count and is retried on the next run.
    const failedJobIds = new Set<string>();

    for (;;) {
      const job = deps.getJobs().find(candidate => !failedJobIds.has(candidate.id));
      if (!job) break;

      const trackRetries = deps.trackRetries ?? DEFAULT_TRACK_RETRIES;
      const retryDelayMs = deps.retryDelayMs ?? defaultRetryDelayMs;
      const delay = deps.delay ?? defaultDelay;

      let failed = false;
      for (let i = 0; i < job.tracks.length && !failed; i += deps.concurrency) {
        const chunk = job.tracks.slice(i, i + deps.concurrency);

        // Retry only what actually failed, so one dead track in a chunk of
        // three doesn't drag the other two through the backoff with it.
        let pending = chunk;
        for (let attempt = 0; ; attempt++) {
          const results = await Promise.allSettled(
            pending.map(track => deps.downloadTrack(track, job.collectionId))
          );
          // The app is going to the background. Taking a paused track as done
          // would drop the job and leave the song half downloaded for good, so
          // the job stays as it is and this run ends; the next one resumes it.
          if (results.some(result => result.status === 'rejected' && result.reason instanceof DownloadPausedError)) {
            return;
          }
          const stillFailing = pending.filter((_, index) => results[index].status === 'rejected');
          if (stillFailing.length === 0) break;

          if (attempt >= trackRetries) {
            failed = true;
            break;
          }

          await delay(retryDelayMs(attempt));

          // The queue can be cleared, or this job cancelled, while we were
          // waiting. Resuming into a job nobody is asking for any more would
          // redownload tracks the user just deleted.
          if (!deps.getJobs().some(candidate => candidate.id === job.id)) return;

          pending = stillFailing;
        }
      }

      if (!failed) {
        deps.onJobComplete(job);
        continue;
      }

      failedJobIds.add(job.id);
      const attempts = (job.attempts ?? 0) + 1;
      if (attempts >= deps.maxAttempts) {
        deps.onJobDropped(job, attempts);
      } else {
        deps.onJobRescheduled(job, attempts);
      }
    }
  }

  async function run(deps: JobRunDeps<TTrack, TJob>): Promise<void> {
    // A reentrant call must await the *same* in-flight run rather than no-op,
    // or the caller's promise resolves before the job it just enqueued has
    // been processed. The rerun flag closes the window where a job is enqueued
    // after the running loop broke out but before the run promise settled —
    // without it that job sat unprocessed until the next app foreground.
    if (inFlight) {
      rerunRequested = true;
      await inFlight;
      return;
    }

    do {
      rerunRequested = false;

      const pass = drain(deps);
      inFlight = pass;
      try {
        await pass;
      } finally {
        inFlight = null;
      }
    } while (rerunRequested && deps.getJobs().length > 0);
  }

  return { run, isRunning: () => inFlight !== null };
}
