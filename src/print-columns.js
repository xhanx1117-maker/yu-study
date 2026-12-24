// Page furniture outside the text columns of these specific booklets.
// Leave the user's crop and the raw PDF intact. Units are source points.
const limits=new Map();
function group(hashes,values){
  for(const key of hashes)limits.set(key,values);
}
group([
  '423a81743ac69c4a14f7fda09e53204a','a39aa826bb5a52c2e2c64fd6930a26be',
  'cd24dc2db26ffa22a644189146e394c0','1fba833b0b17a47eedae4383ee8f3b19',
  'e3c8012e0abea964669c1b78ada28dd8'
],{width:729,leftEnd:355,rightStart:363,footer:961});
group(['81b4362177de6effb78646a280c3c9da'],{width:728,rightStart:366});
group(['d35e4d1b5ceac2a7fe771dfe03980a27'],{width:595,rightStart:301});
group(['21f1a6bf605979369546ef1c53bb74d0'],{width:728,leftEnd:358});
group([
  'f60d5fb75411a10adf3a84d8789974b4','1657a34b8b3f80c8fecb1ca047e77f97',
  'be696c7a1a8c6ac3a451da304e52c4b2','30a1bfc5e70a92c3fa138c48844b17f9',
  '0b4743ce2108480d5f7a714eddf5de32'
],{width:729,leftEnd:345});

export function printedColumn(part,view){
  const region=part.region,bounds=part.examNumber&&limits.get(part.hash.slice(0,32));
  if(!bounds||view.rotation||Math.abs(view.width-bounds.width)>1||region.w>.55||region.w<.27)return region;
  const {width,height}=view,{leftEnd,rightStart,footer}=bounds;
  const x=region.x*width,y=region.y*height,right=x+region.w*width,end=y+region.h*height;
  const a=rightStart&&x>rightStart-10?Math.max(rightStart,x):x;
  const b=leftEnd&&right<leftEnd+10?Math.min(leftEnd,right):right;
  const c=footer&&end>footer&&end<footer+34&&y<footer-60?footer:end;
  if(a===x&&b===right&&c===end)return region;
  return {...region,x:a/width,w:(b-a)/width,h:(c-y)/height};
}
