// 서버와 웹 개발 서버를 함께 띄운다. 하나가 끝나면 다른 하나도 끝낸다.
// (Windows의 npm은 cmd를 쓰기 때문에 "a & b"로는 둘이 동시에 실행되지 않는다)
import { spawn } from 'node:child_process';

const procs = ['server', 'web'].map(ws =>
  spawn(`npm run dev -w ${ws}`, { stdio: 'inherit', shell: true }),
);

let exiting = false;
const stopAll = code => {
  if (exiting) return;
  exiting = true;
  for (const p of procs) if (p.exitCode === null) p.kill();
  process.exit(code ?? 0);
};
for (const p of procs) p.on('exit', stopAll);
process.on('SIGINT', () => stopAll(0));
