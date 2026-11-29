/* 모델이 이 PC에 들어가는지 어림합니다. 앱의 배움 화면, wavrel.com/learn, 생성기(tools/learn.mjs)가 같은 식을 씁니다.
   가중치 = 전체 파라미터(B) × 비트당 바이트, 여유분 = 가중치의 15% + 0.5GB(실행기와 짧은 대화).
   Q4_K_M은 약 4.8비트, Q8_0은 약 8.5비트라서 4비트 0.6GB/B, 8비트 1.07GB/B로 셉니다. 긴 대화는 더 필요합니다. */
(function(g){'use strict';
const PER_B={4:0.6,8:1.07,16:2};
const r1=x=>Math.round(x*10)/10;
/** total: 전체 파라미터(십억 개), bits: 4·8·16, file: 실제 4비트급 파일 크기(GB, 있으면). 처음부터 4비트로 나온 모델처럼 실제 파일이 어림값보다 작으면 그 크기를 씁니다. */
function estimate(total,bits,file){let w=total*(PER_B[bits]||PER_B[4]);if(bits===4&&file>0&&file<w)w=file;const extra=w*0.15+0.5;return{weights:r1(w),extra:r1(extra),need:r1(w+extra)};}
/** 'gpu' 그래픽 메모리에 다 들어감, 'split' 일반 메모리와 나눠 실음(느림), 'no' 이 PC로는 어려움. 일반 메모리는 4분의 3만 쓸 수 있다고 봅니다. */
function verdict(need,vram,ram){if(need<=vram)return'gpu';if(need<=vram+ram*0.75)return'split';return'no';}
const api=Object.freeze({PER_B,estimate,verdict});
if(typeof module==='object'&&module&&module.exports)module.exports=api;else g.Fit=api;
})(typeof window!=='undefined'?window:globalThis);
