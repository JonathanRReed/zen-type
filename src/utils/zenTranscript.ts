export interface ZenCommit {
  start: number;
  word: string;
  delimiter: string;
  prefix: string;
}

/** Remove exactly this commit, including any paragraph break it inserted. */
export function takeBackCommit(transcript: string, commit: ZenCommit): string | null {
  if (commit.start < 0 || transcript.slice(commit.start) !== commit.prefix + commit.word + commit.delimiter) {
    return null;
  }
  return transcript.slice(0, commit.start);
}
