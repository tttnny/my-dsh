import { appendFileSync } from 'node:fs';

export function startTimer(label) {
  const start = performance.now();
  return (detail = '') => {
    const ms = Math.round(performance.now() - start);
    const line = `${label}${detail ? ' · ' + detail : ''} · ${ms} ms`;
    console.error(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
  };
}

export async function timed(label, work) {
  const finish = startTimer(label);
  try {
    return await work();
  } finally {
    finish();
  }
}
