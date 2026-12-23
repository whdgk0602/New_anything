import { setInterested } from './api';

type OnFail = (saved: boolean, err: unknown) => void;

/**
 * 관심 표시를 뒤에서 저장한다. 화면은 저장을 기다리지 않는다.
 * 빠르게 켰다 껐다 해도 마지막 상태가 남도록, 누른 순서대로 하나씩 보낸다.
 */
export function createInterestSaver() {
  let queue: Promise<unknown> = Promise.resolve();
  const pending = new Set<Promise<boolean>>();
  const latest = new Map<string, number>(); // 후보마다 마지막으로 누른 번호
  const saved = new Map<string, boolean>(); // 서버에 저장된 값
  let count = 0;

  return {
    /** 실패했고 그 뒤로 같은 후보를 다시 누르지 않았으면, 서버에 저장된 값과 오류를 onFail로 알린다. */
    save(candidateId: string, interested: boolean, onFail: OnFail) {
      const no = ++count;
      latest.set(candidateId, no);
      if (!saved.has(candidateId)) saved.set(candidateId, !interested);
      const job = queue.then(async () => {
        try {
          await setInterested(candidateId, interested);
          saved.set(candidateId, interested);
          return true;
        } catch (err) {
          if (latest.get(candidateId) !== no) return true; // 뒤에 누른 저장이 결과를 정한다
          onFail(saved.get(candidateId)!, err);
          return false;
        }
      });
      queue = job;
      pending.add(job);
      void job.then(() => pending.delete(job));
    },
    /** 남은 저장이 끝나기를 기다린다. 하나라도 실패하면 false. */
    async flush(): Promise<boolean> {
      return (await Promise.all(pending)).every(Boolean);
    },
  };
}
