/** AI 응답을 기다리는 동안 보여준다. 무엇을 하는지는 버튼 문구가 말하고, 여기서는 기다려야 한다는 것만 알린다. */
export function Working() {
  return (
    <div className="sheet working" role="status">
      <p>수십 초 걸릴 수 있어요. 이 화면을 닫지 말고 기다려 주세요.</p>
      <div className="working-lines" aria-hidden="true">
        <div className="loading-line"><i /></div>
        <div className="loading-line"><i /></div>
        <div className="loading-line"><i /></div>
      </div>
    </div>
  );
}
