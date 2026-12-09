/** "알아 두실 것" under the hero: open at first, can be folded. */
export function KnowFirst() {
  return (
    <details open className="group rounded-[14px] border border-line bg-surface px-[22px] py-2 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
        <span aria-hidden="true" className="mr-2 text-xs text-text-2 transition-transform group-open:rotate-90">▶</span>
        알아 두실 것
      </summary>
      <ul className="mb-2 list-disc pl-5 leading-relaxed text-text-2">
        <li>여러 사람이 함께 쓰는 서비스입니다.</li>
        <li>올린 이미지와 결과 파일은 1시간 뒤 서버에서 삭제됩니다.</li>
        <li>요청은 한 번에 한 건씩 처리합니다. 다른 요청이 있으면 기다립니다.</li>
        <li>잘 안 되는 것: 작은 대상, 많은 개수, 도면, 특수 영상, 한글 글자. 자세한 내용은 아래 "한계"를 보세요.</li>
      </ul>
    </details>
  )
}
