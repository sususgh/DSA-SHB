/**
 * Detect locally installed BigFish music runtimes without downloading or executing
 * anything. The UI can use this to explain exactly which optional engine is ready.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface MusicRuntimeTool {
  readonly id: 'chromaprint' | 'ffmpeg' | 'essentia' | 'demucs';
  readonly ready: boolean;
  readonly executable: string;
  readonly version?: string;
  readonly reason?: string;
}

async function probe(
  id: MusicRuntimeTool['id'],
  executable: string,
  args: string[],
  timeout = 5000,
): Promise<MusicRuntimeTool> {
  try {
    const { stdout, stderr } = await execFileAsync(executable, args, {
      timeout,
      maxBuffer: 512 * 1024,
      windowsHide: true,
    });
    const version = (stdout || stderr || '').trim().split(/\r?\n/, 1)[0]?.slice(0, 180);
    return { id, ready: true, executable, version };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return {
      id,
      ready: false,
      executable,
      reason: code === 'ENOENT' ? '未安装或不在 PATH 中' : error instanceof Error ? error.message : String(error),
    };
  }
}

/** Readiness checks only; does not install packages or contact external services. */
export async function inspectMusicRuntime(
  options: {
    readonly fpcalcPath?: string;
    readonly ffmpegPath?: string;
    readonly essentiaPath?: string;
    readonly pythonPath?: string;
  } = {},
): Promise<MusicRuntimeTool[]> {
  const python = options.pythonPath || process.env.BIGFISH_PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
  const results = await Promise.all([
    probe('chromaprint', options.fpcalcPath || process.env.FPCALC_PATH || 'fpcalc', ['-version']),
    probe('ffmpeg', options.ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', ['-version']),
    probe(
      'essentia',
      options.essentiaPath || process.env.ESSENTIA_EXTRACTOR_PATH || 'essentia_streaming_extractor_music',
      ['--help'],
    ),
    probe('demucs', python, ['-m', 'demucs', '--help'], 15000),
  ]);
  return results;
}
