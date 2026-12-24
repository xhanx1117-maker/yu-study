// Display-only context for reviewed OX statements. The lookup checks both the
// option fingerprint and the source topic. No full papers, answers or user state.
// Unknown editions retain their own heading and the original option.
export const reviewedCues=new Map();
function add(keys,cue){
  for(const key of keys.split(' '))reviewedCues.set(key,cue);
}
const prefix=(text,keys)=>add(keys,{text});
const expand=(from,text,keys)=>add(keys,{from,text});
const caption=(title,keys)=>add(keys,{title});
const caseLabel=(label,text,keys)=>add(keys,{label,text});

prefix('공유지의 비극에서는','d374e78f7226dcd44b84dd0c f871a1af5c9535e44b84dd0c');
prefix('공유지의 비극은','475280ab8e73200a4b84dd0c 2d0956953f09f53c4b84dd0c');
prefix('변혁적 리더십은','91fe503c74460671e10491ab');
prefix('변혁적 리더십에서는','506e3c1e33222e66e10491ab 1500a298141a5eb5e10491ab a7dce8cf7b950cdae10491ab');
prefix('｢공무원 행동강령｣은','a975b7eefc166e77d91c779d ee074c427df08a82d91c779d 5266e00245dee36ed91c779d');
caption('｢지방공무원법｣상 용어의 정의','7614add61d6d403767f736ee e242f685617ee7d367f736ee 716f42070155bfa967f736ee a29d76f8317f50e867f736ee');
prefix('4차 산업혁명에는','023f7dc00624f548e54dd3f4');
prefix('4차 산업혁명에서는','847d5bb131021206e54dd3f4 780d360fc5873ff9e54dd3f4');
expand('개방형은','개방형 인사제도는','674f38650fe1ab3414c5e028 288e198ad885835714c5e028');
expand('폐쇄형은','폐쇄형 인사제도는','13cca0b59dc8003014c5e028 3f8a6c99af26e4a714c5e028');
prefix('개방형 인사제도는','cb6961830992970cba0a2545 c10f1ed19bb83a59ba0a2545 a6706aeaafea18f4ba0a2545 75ee4d6dcf6ffcffba0a2545');
prefix('경제적 비용편익분석에서는','040360740010da9ffa41ea2b 73248b4f89e0e835fa41ea2b');
prefix('경제적 비용편익분석은','ac814e3f15807c7efa41ea2b 33b134a470e8c9d5fa41ea2b');
prefix('계급정년제도란','90da67a785cd25898f2cbda7');
prefix('계급정년제도는','a735a74955feb9698f2cbda7 2ced88ad5be7b9cf8f2cbda7 cf2dbb0aab5629268f2cbda7');
caption('계급제와 직위분류제의 비교','50ddae32d58bb0ef90794119 4b734d51524b532490794119 92fffd9af064f64290794119 214d49d5324ad23890794119');
prefix('계급제는',
  'dc444dc31281436efa000cb7 e0c50c1c03dd05a9fa000cb7 9abafb410e251b16fa000cb7 9c8b90f955531925c6b49ed8'+
  ' 6c11a302cff0b8dec6b49ed8');
prefix('계급제에서는','0c32b46f8b86dca0fa000cb7 54622e84f715ed53c6b49ed8 1f33a7fcd8f15cecc6b49ed8');
prefix('계층제란','16b037a10326196b87b9abca');
prefix('계층제에는','08b4c29f59e19ccf87b9abca');
prefix('계층제에서는','37ae14fc17ed5a0887b9abca');
prefix('계획예산제도(PPBS)에서는','05913ddde663c6243f69c4bc 21045f969b8555fb3f69c4bc');
prefix('고위공무원단은','54522fabb2d30a1bb03864a0');
prefix('고위공무원단제도에서는','9100554e20aea5bdb03864a0 c955708f0e290e53b03864a0');
caption('공공부문에 균형성과표(BSC)를 도입할 때 중시할 관점','8f7548780fb49099ad7668c1 4541aeb7910d7d14ad7668c1 d8ec438d6adb9863ad7668c1 ee6782155daf55d1ad7668c1');
prefix('공공선택론에 따르면',
  '76e829f2b2786f72c136fc36 a06e8e511e4024e120a04306 ef57ab4b817201b620a04306 0c8be5c5ec98e31e20a04306'+
  ' 376142e611adb71920a04306');
prefix('공공선택론은',
  '6581de799fe1218dc136fc36 20e717a5eda8b2fcc136fc36 fd6bdde9b180f7e3f89f33cd daeaac8a6db15178f89f33cd'+
  ' c1448aaccb49e437f89f33cd');
prefix('공공선택론에서는','b30c7442b5fb84a6f89f33cd');
prefix('공공선택이론은','2fc3b17eea0dcfa1a3d01544 ac54cc04f1af2fffa3d01544 b295322ce0f13071a3d01544');
prefix('공공선택이론에서','4a510e7e55db4b65a3d01544');
prefix('공공재는','bc5b67f91656e4eb07d1fc6f');
prefix('공공재란','207b8e3224245edd07d1fc6f');
prefix('공기업 민영화는','9460f381592add1a9cc36374');
prefix('공론조사는','3667f8111d2ec55108ac99e4');
prefix('공무원 단체활동 제한론에 따르면 단체활동은','f448de4b9f22f8cdf1754993 3af79f3095045d66f1754993');
prefix('공무원 단체활동 제한론에 따르면 단체활동으로','5cbd397a847ad8b3f1754993');
prefix('공무원 단체활동 제한론에 따르면 공무원 단체의','89a53c09615346c8f1754993');
prefix('공익에 관한','4794f7def39fda49f4b15498');
prefix('관료제에서는',
  'fad8fb4d6bda2945f7796349 a3066b0dfc461a24f7796349 9732f31f0479b520f7796349 777fe53d3933fea4f7796349'+
  ' eea6701026c8ddecf7796349 28afd41e07d4a546f7796349 8c6cbfe009b28e493ff59fd7 bbac828b47e8dc6f3ff59fd7'+
  ' f046f6a29938c1943ff59fd7 93507076a468770b3ff59fd7 a27c17a73ba34efdacc21f57 1e42132edfcb195facc21f57'+
  ' 484bae7f73884812acc21f57 c92397305ace7d95acc21f57');
prefix('광역행정의','1c4b821c7bece3b1037ce431 12257a8381f5028f037ce431');
prefix('광역행정은','f438bb66328c2cb1037ce431 b1ef0c000800d407037ce431 df10519ca52b93bd037ce431 fa52793f594d3f94037ce431');
prefix('규제영향분석에서는','1a68d204085db1ccfefb1380');
prefix('규제영향분석은','294149ea09f8e2c3fefb1380 a5c9fee35047196efefb1380 aab6080ed1e77b20fefb1380');
prefix('균형성과표(BSC)의',
  'd006cb29fd98e54a08b0df9c d3efb588ae0637fc08b0df9c 12cad0323711e8dd08b0df9c 1c9ab3ea216de04b08b0df9c'+
  ' 60a64cd4b835148557b0e03d 4820ad0b1eb85ba057b0e03d 7df491853220267457b0e03d 2f06579af7dba03557b0e03d');
prefix('균형성과표(BSC)에서','afe7b9a764eb969208b0df9c');
prefix('균형성과표(BSC)는','26d9cb3eeef4af8a08b0df9c 03d66d0b5553b59608b0df9c 5c8772f5ef380bcb08b0df9c');
prefix('페로(Perrow)에 따르면','76adb92800939a97cd3ccb6c 81041860c1e152cccd3ccb6c 2253d12bbe536caecd3ccb6c 4baea07eda88476ccd3ccb6c');
prefix('넛지 이론은','269362c5c41070a248d31714 1266339a442fa23d48d31714 8e9ea7b640d63c7348d31714');
prefix('넛지 이론에 따르면','1d24d4831ff3476748d31714');
prefix('네트워크 조직에서는','1cd67adc362d4c1d3220cbf6 a6768d2a1724f5f23220cbf6 66d4dd1a6ced02b33220cbf6');
prefix('네트워크 조직은','ca4ae60ac337870e3220cbf6');
expand('조정자로서 관료의 역할 상을','뉴거버넌스는 조정자로서 관료의 역할을','ff8075d6305074d634763a3c');
prefix('뉴거버넌스는','72f962a0d4776f7634763a3c 95827f10d4dda83834763a3c c0b77e6e9c53359934763a3c');
prefix('다면평가에서는','2f9623ee2b0c72742dfac83c a42db7e693da17772dfac83c 6d2cd6e13b51b54e2dfac83c 1ff93d1f16b74d302dfac83c');
prefix('다원주의적 민주국가에서는','b192f2f5ee028af827368a62 cd96501ebb9e145d27368a62 5612c9aaaac1774c27368a62 4f880646dad30fc327368a62');
caseLabel('마을 목초지에 방목하는 소가 늘어난 사례','','e2ab4b559190e0f3b2c5760d f1074ce801a66d76b2c5760d f2671bbc8d81c342b2c5760d 912da377e329b216b2c5760d');
caseLabel('정책 효과와 변화의 시점·순서·소요 시간','이 이론은','ec27586353bf978fb0ae1c07 fe5b55906bcc4c78b0ae1c07 9b2688d39fb38f90b0ae1c07 068d159c672cb46bb0ae1c07');
caseLabel('자동차의 이중 제동장치와 건물의 비상 발전시설','두 사례에서 추구하는 행정가치는','b9f07bcd2303c3e563fb6735 af30fa050b89c39063fb6735 b3b1080745aa791563fb6735');
caseLabel('자동차의 이중 제동장치와 건물의 비상 발전시설','두 사례의 행정가치를 추구하면','fb89017e3c157dc763fb6735');
prefix('대표관료제는',
  'ca0c51c17e41fa4bcfb5542b b9259e69aa9859e4cfb5542b c57cbbad0198a7c9cfb5542b 2bd2f6be3565b729cfb5542b'+
  ' edf4ddfa497697facfb5542b f9e873b0c3a84f43cfb5542b ad1cf1f7358a6bfccfb5542b e92dbb8a29e4ba6ccfb5542b'+
  ' b33ccb9bbe42eadacfb5542b');
prefix('대표관료제에서는','034b2eac3d24d914cfb5542b a10920ad98427dc6cfb5542b');
prefix('던리비의 관청형성 모형에 따르면','8e7beee7ff8fc4760e22885c 8408fdb80f36a9210e22885c 3b6739b3859542dd0e22885c 951365523e3cc72a0e22885c');
prefix('덴하트와 덴하트의 신공공서비스론에 따르면','f514aeada6073e00f418d709 b7c7847cda9f2980f418d709 dedac7799cbe1635f418d709 768c4035e8061e5df418d709');
prefix('딜레마 이론은','6bb9a43b81be5b5d1f303cff');
prefix('딜레마 이론에 따르면','425dafd483efa8841f303cff');
prefix('라이트의 정부 간 관계모형에서',
  '881dd65378dbe9b0069e7c59 26dfbae2328583d2069e7c59 cb4020b13d698f29069e7c59 c44cb83ad2a25768069e7c59'+
  ' c45adbd87605f97fa8e98c00 16ca9254a37c7a6aa8e98c00 85e3415f41be722aa8e98c00');
prefix('로위의 분배정책은','e44783b18ebc8b15772498c3 ce276b51e63c5ebc772498c3');
prefix('로위의 분배정책에서는','0f4db3e87dceb35b772498c3 ed6bdb658e8eb189772498c3');
prefix('롤스의 정의론은','c81b98872e1c0d4d75f19cb2 630957988a6dfadc75f19cb2 097cf9a904f5bfa96b447236');
prefix('롤스의 정의론에 따르면',
  '75e2d1fb3f5bee5f75f19cb2 f44e9974a11199a775f19cb2 07cea7c6c5d694f36b447236 1a4a3e2e74e0512e6b447236'+
  ' 3261576724af749a6b447236');
prefix('롤스에 따르면','0ed33e72ff48c4bf3928aeb3 77c4474ddb4f19ae3928aeb3 033024f3e31199313928aeb3 a37cd735ea195af33928aeb3');
prefix('롬젝과 듀브닉의 행정책임성 유형에서','836a7b1427a8021eef6162c0 b201aa89f3a7d34eef6162c0 68e3507157998e6def6162c0 178bc019ab65a36def6162c0');
caption('루빈의 실시간 예산운영 모형','3157f52e25737338a5bc8338 a1188e9926a56426a5bc8338 6470bcdd83b50070a5bc8338 a49f7ef71094437ca5bc8338');
prefix('리더십의','81c9d36648a097e3d5c00e60 f89a5e79ef27ea4fd5c00e60');
caption('리플리와 프랭클린의 정책 유형','d8b62c99771b86960ad93186 21e337d856f131bf0ad93186 4886d25f22ce49420ad93186 89545250d4edce9e0ad93186');
prefix('립스키의 일선관료제 이론에 따르면','745a353e6eed331498516691 64e95047c53e11cc98516691 7f3debd3ce7b394098516691 b267074e8596903598516691');
prefix('베버의 이념형 관료제에서는','2dd22b306523c554fe6c379e c95ef2424645e969fe6c379e 17683b2257fe5a56fe6c379e 85b3ef436135433afe6c379e');
prefix('매트릭스 구조는','4c4afde05dfd40aaba4762ec 6d7a308fb9cde6bcba4762ec 81c38b7635514dc9ba4762ec 80b6e3ca22a6e287ba4762ec');
prefix('매트릭스 조직에서는','ef02f4e1f1203d1a0bae1263 af35032ef145abb90bae1263 733aa6976dd27dcea355e61f');
prefix('매트릭스 조직은','eca3c462cb260dd60bae1263 b385a17cf520bc980bae1263 70c6927e869db887a355e61f 59c8ad41b0926087a355e61f');
prefix('머스그레이브에 따르면 정부는','8188b397cb97e1aa9cc9a9d6 00564827601a60db9cc9a9d6 01a3753d8a8a948e9cc9a9d6 957910ed33ec419e9cc9a9d6');
prefix('무의사결정이란','8761b6ed719e59f221702c04 55d9dfe4f657e39221702c04 2ba75f961ccd5e2621702c04');
prefix('무의사결정 과정에서는','03c4c06d238c6b5321702c04 4c6a3e46669678ed21702c04 aa6ca0f0a3e30dca4e7e1a70');
prefix('무의사결정론에 따르면','bb532c0fb01330a721702c04');
prefix('일반적인 델파이 기법은','bebc0d91de269fa824f560e8 fe21b90be8dffd9724f560e8');
prefix('일반적인 델파이 기법에서는','4277b419727ca7a824f560e8 ad43f568a0bf57a224f560e8');
prefix('민츠버그의 조직구조 유형에서','8207a69ee01346509827fd2a 0268d4d9c93037f29827fd2a 54d82d54546282949827fd2a');
prefix('민츠버그는','d1ca857e50ca350c9827fd2a');
prefix('바우처 제도는','baf29eb020bd514920bf99fc aa8b6030e3cd076a20bf99fc 3892df230c3b3b6120bf99fc');
prefix('발생주의 복식부기는','ece98c63fcff27e99e1fda16 289faee632cfd9a69e1fda16 fca323a53735e63a9e1fda16');
prefix('발생주의 복식부기에서는','9abf64295dbed0689e1fda16');
prefix('발생주의 회계에서는','56f054fbba0cdf61acfc325e fa9562c9f5b1d499acfc325e f2d0dc7d5a8fa5e7acfc325e 1c74ec9f9726b666acfc325e');
prefix('버먼의 적응적 집행 모형에서','b1f6c731fa1d035f43d389c1 b7d0a05abc5ce4bf43d389c1 0bc5f416363e328943d389c1 890ee4ba7dacbf7a43d389c1');
prefix('베버의 근대 관료제에서는','487764c690de64cdb2fa8b14 18a159cd462a4659b2fa8b14 fbc4321302de7688b2fa8b14 8d82f0a8986f2ee8b2fa8b14');
prefix('베버는','29a7e86163b1cc716d2f6ec0 8dc7f09b2c3b5c0a6d2f6ec0 0afce38bcb41ab126d2f6ec0');
prefix('베버의 관료제 모형에서는','82174e6407ebcb516d2f6ec0');
prefix('분업을 하면','ea5002b2d26fcd028437a522');
prefix('비교행정은','32303de82a1aad67858217cd 138a173febaeef9a858217cd 4dbb396fef78c5c5858217cd 74890b7f8730344d858217cd');
prefix('비용·편익분석에서는','f55c714b051354838f99482a 219456ff2e964be98f99482a 8f715d39339111b18f99482a');
prefix('비정부조직(NGO)은','5eb4db1c5b37350797a62b9c 5ed2e9fceb2d446d97a62b9c a1b3ef54ec22c43797a62b9c 98263e8186173ad397a62b9c');
prefix('사바스의 공공서비스 분류에서','668e538f3e00febcb83d0add cb9755e00d9ca921b83d0add 81fc2a82485a6fd1b83d0add 18e07016dbdcf3b3b83d0add');
prefix('사바티어의 옹호연합모형은','e831db2fd2b7a21f420b5c9f 5df305cda40b50f4420b5c9f');
prefix('사바티어의 옹호연합모형에서는','e1fc0a601d4c0810420b5c9f bf16e6d3ec1cf033420b5c9f');
prefix('사이버네틱스 의사결정 모형은','f62b05b141533279999318a8 692ce426ed01b89a999318a8 f2831ced063f4c8a999318a8');
prefix('사이버네틱스 의사결정 모형에서는','d3ca69401830380f999318a8');
prefix('사회자본이론에 따르면','2e6adef6b3d91d877d02e314');
prefix('사회자본이론은','0b1f7423ee55c91f7d02e314');
prefix('신고전 조직이론은','9ddeb6dcfd957c3ebada7934 c65364405f52ffc9bada7934 bc58f04a4a364ba6bada7934 f99832bf2222c84cbada7934');
prefix('신공공관리론은',
  '9157bc04cc320609d5238ff2 05be6294e2f92880d5238ff2 38bc5aba253e4e9dd5238ff2 095de8dbcf61d602d5238ff2'+
  ' c0c63bb17dad3a695115334c ec6767a9d53dc7825115334c ffd8f4774d856ae35115334c ec17480fdf267b905115334c'+
  ' d392caaea4168d42300ff5cb 0dbc639a7e151369300ff5cb 737b613d12adc8b1300ff5cb 635b8f52905b59280eed4495'+
  ' 8f3c30b5d2a18e8c0eed4495 3e199bb07a3fde0b0eed4495 01b951a1f30ef52f0eed4495');
prefix('신공공관리론에서는','4d5298f9ce6e0e9b300ff5cb');
prefix('신공공서비스론에서는','3db0d96e6948c1ba86bd0fc0 2150d1e5b197c58886bd0fc0 890d879d892ef09886bd0fc0');
prefix('신공공서비스론은','07162a240e25cee386bd0fc0');
prefix('신공공서비스론에 따르면','4be4a8e5363d3c294640ef04 b8672fd9c39626334640ef04 0d4fb390c527c5b04640ef04 e98acc10d8ca58c54640ef04');
prefix('신제도주의에서는','6ddc02051d69a2144521f49b be04076c66bd6e5c4521f49b');
prefix('신제도주의는','042d932ac3927a454521f49b');
prefix('신행정학은','d1a35d7db6cbd1390ca541a8 94a40b45e5c1ed9a0ca541a8 a6227656623536020ca541a8 1e9f2067f57650e20ca541a8');
prefix('쓰레기통 모형에서는','8e0243d829496da446ec3285 b867bad2d0a7989a46ec3285 fb144e39724e183946ec3285');
prefix('쓰레기통 모형은','a001725a9e6aa5ef46ec3285');
prefix('애드호크라시는','a94bcc67c2cc0dc7232b4910 16359702834287c0232b4910 1927dd397290fdbc232b4910');
prefix('애드호크라시의','67a4c611f07ad629232b4910');
prefix('앨리슨은','e2fc785eef75fea8b813078f 7f320945c088a0649e11ae13');
prefix('앨리슨의 조직과정모형에서는','8fb51722fb8ed213e420bd27 acdee11fb45ea011e420bd27 27f381c2f791008ce420bd27 1e7a7f9b49264227e420bd27');
prefix('앨리슨의 의사결정모형에 따르면','b4258526fed836a49e11ae13 f68a4cc0f90550989e11ae13');
prefix('앨리슨의 세 가지 의사결정모형은','c11d561b0da75be49e11ae13');
prefix('예비타당성조사는','5749a0da36e81c1267b270d9');
prefix('예비타당성조사에서는','ce22adeee4b6c2ec67b270d9 7325b8785cc08d7067b270d9');
prefix('예비타당성조사에서','f4e89e3fa954515367b270d9');
prefix('예산결정에 대한 공공선택론적 관점에 따르면','a8a9d3ff19f70291790cbc78 fcf1209d1b71dcaa790cbc78 0351de71b30e9ccb790cbc78');
prefix('예산심의는','f9e9efaa3c58d615817d0c69 2a179ba62b527f18817d0c69');
prefix('예산통일의 원칙이란','44b23c6d2b0a2e55624b6f0f cd72aa371eb92470624b6f0f');
prefix('예산통일의 원칙에 따르면','a8bb7d54a23e029d624b6f0f 030834d72aedbc4f624b6f0f');
prefix('옴부즈만은','0f1292e11af6f25eaba555f0');
prefix('옴부즈만 제도는','74ecbdd0b7ba3923aba555f0');
prefix('우리나라에서 고위공무원단 제도를 운영한 결과','5ea9cabe0e7e4a155b894cf1 d19a8477e3acbe3f5b894cf1 9472c8dc7ea8b8995b894cf1');
prefix('우리나라는 고위공무원단 제도를 통해','69157ceee9804b5c5b894cf1');
prefix('우리나라는 고위공무원단 제도를','5e1d2de33261043461a8b998');
prefix('우리나라의 고위공무원단 제도에서는','4334f821c225066d61a8b998');
prefix('우리나라 고위공무원단에는','5eaf959433f3a3ce61a8b998 311fe6b904d5aa4461a8b998');
prefix('우리나라의 균형인사정책은','b572df461cab234486d6f520 078149bf0430e4ce86d6f520');
prefix('우리나라에서는 균형인사정책의 일환으로','bbb780c9edfbf77e86d6f520');
prefix('우리나라는','2f00298b5e89eba1bd945ba2');
prefix('지방자치단체의','0f7c9d9f30809e10816544fb 31df4b5de377c138092d84c2 aa88409c88c131f4ab660a39');
prefix('우리나라의 특별회계는','0de91fc3630cabc2481806c8 6cfe42130e54465c481806c8');
prefix('우리나라 행정기관 소속 위원회는','bd612c26619e458218037528 b93d9d85364fe77918037528');
prefix('우리나라의 공공부문 빅데이터 정책에서는','1b9854ced07a8b8ed1cdc4ae');
prefix('국고채무부담행위는','a96d146cbda33d2461e9e39b 62dd49763987eb5261e9e39b 204d52b0d84300d361e9e39b');
prefix('국고채무부담행위를 할 때는','07a29ec938b0750061e9e39b');
prefix('다면평가에서','b171cde7b095f0c4e2c2ceee');
prefix('우리나라의 책임운영기관은','c1a67375843dbfb96c01270d');
prefix('우리나라의 프로그램 예산제도는','9aec3f23d7278126648eab27 bb3b30a1a227c268648eab27');
prefix('우리나라의 프로그램 예산제도에서','e5f4d4481487fd6d648eab27');
caption('윌리엄슨의 거래비용이론에서 계층제가 시장보다 효율적일 수 있는 근거','eff725d9b1a57314f5b9a3e1 fa79ad0b50f81df6f5b9a3e1 b65bbc96f4016cc2f5b9a3e1 6a17e16958af7613f5b9a3e1');
prefix('윌슨은 『행정연구』에서','9346c92e8d63fe48a97051a7 43bfa458b56d10bea97051a7 d99a92766d956f2ca97051a7 e81434eebb156023a97051a7');
prefix('임기제공무원은','f9124beb3015e74bbde2a992');
prefix('자원의존이론에 따르면','c2f36c9f64176579f578587d 721c26478470474af578587d 8d38bb63b0f56b20f578587d');
prefix('자원의존이론은','2dc6403f6663d558f578587d');
prefix('자치경찰제도를 도입하면','c3f86dcd8307c8a96a1f6a78 d0fe5e49531e285c6a1f6a78');
prefix('전략적 인적자원관리에서는','b8261a124c9921dad9fe0dca a1c8af0c790093d5d9fe0dca 22d3c5c30b6dfacfd9fe0dca 825927ab5ad9fec2d9fe0dca');
prefix('전문경력관에게도','b96d738053a9c7a176f16e71');
prefix('학습조직은','b9962f4ca371114b8417fff8 2ff6b231fe4569ba8417fff8 0f8dc1bfa57a159f8417fff8');
prefix('점증주의적 예산결정은','8fcb2a8aed9b67bafe137bba e6bea2b3a87fa0b0fe137bba bf09db707aa190e0fe137bba');
prefix('점증주의 예산결정이론은','eea7c61684c463b9fe137bba');
prefix('정보화 사회에서는','56efea334cdb3f1909c6f762 8610e2c4d4810cde09c6f762 addab8f97f9fbcdf09c6f762 91d5da36076daf1009c6f762');
prefix('라이트의 정부 간 관계모형은','517cb6c92015fca3a8e98c00');
prefix('정부의 위원회 조직은','d0b9fab38eef4ac1eac83143 0223c866391da4e3eac83143');
prefix('정책 델파이는','cc66c6ea5534831c4a3abedd b0a4ead0958ee5894a3abedd');
prefix('정책 델파이에서는','ee9b9a383f09dc4d4a3abedd a1322b9a007e34d74a3abedd');
prefix('정책결정의 회사모형은','ce8ece795339e0eff00f69dd cc6d7c049b83043ff00f69dd a4e11ce85172bc4ef00f69dd 93097b7dde65db74f00f69dd');
prefix('도슨과 로빈슨의 경제적 자원모형에 따르면','f8dbf0c4213375b9cd38cd3d aef1f6d5ff2718bfcd38cd3d 07c1469c28fba781cd38cd3d 7aa814880338b259cd38cd3d');
prefix('점증주의는','0859ac2650a54570cb1cfd49 844fd340025c2669cb1cfd49');
prefix('점증주의에 따르면','12c4daeffd45f970cb1cfd49 2ac705d30f25ff6bcb1cfd49');
prefix('하위정부는','46d7c57e5793c1dac1ddab46 ae7fbe8af44dc268c1ddab46');
prefix('하위정부 모형은','b77d8644213a5255c1ddab46');
expand('헤클로(Heclo)는','헤클로(Heclo)는 하위정부 모형에 대해','84e98b7134fe452ac1ddab46');
prefix('정책네트워크이론은','66d229fa5e12d17c85655495');
prefix('내부수익률(IRR)은','2f31283348ccb3d5b827e13e');
prefix('정책옹호연합모형은','2e30c48141c10831130a5b07');
prefix('정책옹호연합모형에 따르면','685d8bcbf5b3e78b130a5b07 c7444f9f446011db130a5b07 019063552427ef23130a5b07');
prefix('정책집행의 상향적 접근방법은',
  'ae6d4ec093906d3ed336111d 3ecd892fd620e450d336111d 9dfecc31da675c96d336111d 48ea54528e03d706ad91f7a3'+
  ' ebbd69687c48bcb8ad91f7a3 abb96a3b93878fdaad91f7a3');
prefix('정책집행의 상향적 접근방법에서','b5643086931b9cbed336111d');
prefix('정책집행의 상향적 접근방법을 설명하는','a59d8f05af28232ead91f7a3');
prefix('정책집행은','1c098e7f9fd5f9fa21355971');
caption('정책커뮤니티와 이슈네트워크의 비교','f9dfe0bcb59ecd038aab420f 5374957441d83ad08aab420f f5af181874bf754c8aab420f 47efd2a6d6292ac38aab420f');
caption('정책평가의 타당성','df67feb9bcd59bd72b33a891 ead78b1a3bbd43b02b33a891 951961128923d5892b33a891 47db9e18592b18812b33a891');
prefix('정책평가의 논리모형은','6a471969f5213c73bd094f03 d37438f9e0041703bd094f03 9a47db7d0e1d1beebd094f03');
prefix('정책평가의 논리모형에서는','dd16df48577651fbbd094f03');
expand('확산은','정책혁신의 확산은','bbf93ef979bb4c6a8a1ddaef');
prefix('정치·행정 일원론은','7532b93901337d89851271fe');
prefix('정치·행정 일원론의 발전에','3c4454612d3936f3851271fe');
prefix('정치·행정 일원론에서는','c2c7cbd6b749255c851271fe 9af198955ab84b36851271fe');
prefix('제3종 오류는','2c909f7d86cbb82ee24dc1b4 6feb3147874d5f87e24dc1b4 6a4b8609f45b30bfe24dc1b4 0c3448d45eae1147e24dc1b4');
prefix('조세지출 예산제도는','5ec07929111833fb98e1af81');
prefix('조세지출은','79ade891ddb5660c98e1af81');
caption('과제 다양성과 분석 가능성에 따른 조직기술 분류','09b534319d7d333a15f823cc 10d674352ab1e4c515f823cc 7f6cbefc8af30a7415f823cc 22556cc35a9fecd915f823cc');
prefix('조직시민행동은','eb61814c506b23006ad636b9');
prefix('조직군 생태학은','a1db20f2484e7a5a26ae61a7 96b31587cab56a6926ae61a7 748d583a80a9ffef26ae61a7');
prefix('조직군 생태학에서','3eb561233c7e653226ae61a7');
prefix('중앙인사기관의 유형 중','e1c605d7fb86f3e25594f533 853f64ddde26097b5594f533');
prefix('중앙정부의 일반회계는','26582847f3481f2f2bf0e4ea a761df376529e1692bf0e4ea');
prefix('중앙정부 일반회계의','e09134074541d3462bf0e4ea');
prefix('지방재정조정제도에는','6b56dc5ecb748d7dd2fcb16e');
caption('지식정보사회의 새로운 조직 형태','11684120acd107459e49a2ac 71957c30b81c91199e49a2ac 7c92fb419c4643ec9e49a2ac bb9c99abc23d5e669e49a2ac');
prefix('직무급 보수체계에서는','8b3a20280a1b66ddb9852517');
prefix('직업공무원제는','30f61b80140a0f03423d1b76 0c653c1e0c797b0b423d1b76 43409e1668790deb423d1b76 ecca575f6a09124c423d1b76');
prefix('직업공무원제에서는',
  '16a7bbcbf9e5c8fa423d1b76 167d648c7e1cdf34423d1b76 4cd70d208dfc8838423d1b76 b6845f9ce78e17e0423d1b76'+
  ' a31dd7b303ea2026423d1b76');
prefix('직위분류제란','09d6983a63740c8566c28c68');
prefix('직위분류제에서는','0b6f13a94eaa02da66c28c68');
prefix('직위분류제는','0bd0593fb8e6340f66c28c68');
prefix('직위분류제에서','334706635bc8ff2fef00d3fc e485b27d7cf55dd3ef00d3fc 00d1ab06e094952bef00d3fc 950512eec1a8cab9ef00d3fc');
prefix('참모는','284974aac06bd6ed6ed8e0aa ca3c1c51b56ea7db6ed8e0aa 7dfdbe2a0b9394976ed8e0aa ec251dea197af5516ed8e0aa');
prefix('총체적 품질관리(TQM)에서','f32add9686c8b82603b3e65c');
prefix('총체적 품질관리(TQM)는','e1fd81f27dcc10d003b3e65c cbd8d5186d949d3703b3e65c');
prefix('추가경정예산이란','aef3fe912af48960b5aa5d9b');
prefix('추가경정예산이','96745d02033bea8eb5aa5d9b');
prefix('추가경정예산은','0f2c35fb9041486db5aa5d9b');
prefix('킹던의 정책의 창 이론에 따르면','9452529b9836e0a833e3cf27');
prefix('킹던의 정책의 창 이론은','76f633a0f639423633e3cf27 dbe4336bb168091533e3cf27');
prefix('토머스는 대인 갈등관리 방안을','48ca79e5f468b3f45b58b5e6');
prefix('토머스의 갈등관리 모형에서','b1138e1f244495a55b58b5e6 46332529829dd9af5b58b5e6 e00cda4f5a2f54fa5b58b5e6');
prefix('통합재정은','9cfc6e2c3c1a7b81c1b55960 23e623694a3f18e9c1b55960 c6285551ca71e4f0c1b55960');
prefix('특별지방자치단체는','b2564f4508fcdb3b1d00a9f7');
caption('특별지방자치단체의 설립 이유','3d7c339b61905f791d00a9f7');
prefix('특별지방행정기관은',
  '239e3a5de62b9cbdde533bb1 0a8a4bbd9387161ade533bb1 07040ab54adf6358de533bb1 b2794d742089ddb5de533bb1'+
  ' ec6b8082d0f37db3de533bb1 09bf350914ef9feede533bb1 3fa2d522f58db666de533bb1 fa53ddd1a84fb2f5de533bb1');
prefix('특별지방행정기관의','0d7196cf4f836ca8de533bb1');
prefix('특별회계예산은','167d5bd510a6de69aeb1cd48 1e6ea06e1c1be708aeb1cd48');
prefix('티부 모형의 가정에 따르면','b04fc657a3562a4e81aee379 d80081e51b4ab1a381aee379 6f90adb075f2048181aee379 8ff183d4e3e1ba7381aee379');
prefix('파킨슨의 법칙에 따르면',
  '1145685fce4fda4661d9d6ff 80998411e694d19061d9d6ff a153841b4a011cb2d67b0e09 ba6d37337d415922d67b0e09'+
  ' a9cf05bc62db30d2d67b0e09');
prefix('파킨슨의 법칙은','43839ad021f5e49c61d9d6ff cd96ad57f091d52a61d9d6ff fd5ae17e9fc55189d67b0e09');
prefix('포터와 롤러의 동기부여이론은','c576f560062f134d94d28919 ba1d78cf19bae2f094d28919 0f862498874b8c0294d28919');
prefix('포터와 롤러의 동기부여이론에 따르면','99c871d0c0fa80cb94d28919');
prefix('품목별 예산제도는',
  'faad555d55a2fe9587d5d30a cce90b2e91b8a7c187d5d30a 84704b7af6c15c2587d5d30a ea5ed7b7c86bcc4587d5d30a'+
  ' c4ca637974cd18a487d5d30a 40ceea67d495cd6987d5d30a 7de1d8ca427d523087d5d30a 44d5840c72a45a1187d5d30a'+
  ' ef852aa90f6c6d0b87d5d30a 85f6f67e1ac4dd0c87d5d30a 291beb0a2246392f87d5d30a');
prefix('품목별 예산제도에서','addb6fd6a5d45ab187d5d30a');
prefix('피터스의 정부개혁모형 중','01698c7536f30137a0e2d25b f11c0aa4772c6f3ca0e2d25b ed53bdfd867e4ad2a0e2d25b bbb847e18f94175ca0e2d25b');
prefix('피터스의 정부모형 중','f1c055545c8377c664729bc0 3907595eb9a84fef64729bc0 16dae92c366add1a64729bc0 eefe4a801fccf7c064729bc0');
prefix('학습조직에서는','e4956c9388d3e15bee246ece fe2c46727ace9bb9ee246ece 0eafbfe9f9abb117ee246ece 4b578b884025d064ee246ece');
prefix('해크먼과 올드햄의 직무특성모델에서','55310d61b2c908eb98a0e093');
prefix('해크먼과 올드햄의 직무특성모델은','a425027d50367e4598a0e093');
expand('이 모델은','해크먼과 올드햄의 직무특성모델은','8a316682fa6d927398a0e093');
prefix('리엔지니어링(BPR)은','098cb7ec6e0d3c7901acc042 aa7b14b1134fa05c01acc042');
prefix('리엔지니어링(BPR)에서','ab4af3f05c2f580d01acc042');
prefix('행정관리학파의','88f3402a5b4cf294142a570a');
prefix('행정관리학파는','5326e7278407cf40142a570a 081470d0a419a14e142a570a 1ecd456345fb5781142a570a');
prefix('행정기관위원회는','a0701c04519424ef71bffba1');
prefix('현상학적 접근방법은','c6cbffe3d8e95fba41306bea e4325a23ad1cb31341306bea 941e741f7aa68d730d0e437a');
prefix('현상학적 접근방법에 따르면','7fcc6bfffe79792c41306bea 7881fa97d553e4bb41306bea');
prefix('허즈버그의 욕구충족요인 이원론에 따르면','27e79e5d45ff6851d5bb4398 e944ac8f9582fdefd5bb4398 39af3fb00a5e5237d5bb4398 7e27c8e59a99e878d5bb4398');
prefix('허즈버그의 욕구충족요인 이원론은','2d5ecf1b9deba0562992cdf8 341f8d35c2459a7a2992cdf8 f6c432d0602ed8012992cdf8 211cc02166c1a2042992cdf8');
prefix('현대사회에서 행정기관과 관료의 역할이 확대되는 것은','e9a60f4186060a4c4b6a4bac 15b1f6ed1a348bb34b6a4bac 754ff6aad2c556b14b6a4bac c6aa08d1a764eb274b6a4bac');
prefix('현상학적 행정연구에 따르면','28dfb5b04f813afe0d0e437a');
expand('행정연구에서는','현상학적 행정연구에서는','ff0351c0ea0ea6310d0e437a');
prefix('현상학적 접근방법에서는','47d22c8f747bbcef0d0e437a');
prefix('혼돈이론은','60d537fd72424950334ba8af 17eb6771d9a7ebe1334ba8af eabc3847df8d991d334ba8af f6d0979673a71b19334ba8af');
prefix('후기 인간관계론은','619c3978f70ae90528567be3');
prefix('후기 인간관계론에 따르면','360fa384a9a23e3a28567be3 99f50534776fb57828567be3');
prefix('후기 인간관계론을','115dd2edadebe99728567be3');
prefix('｢토지보상법｣상','702a9a7878af0e7b764729b6');
prefix('｢국가배상법｣에 따르면','0d82bd977fe18cbbfc95329b');
prefix('｢국가배상법｣ 제2조의','89efaf8203db99cf2d75e7b3');
prefix('｢국가배상법｣ 제2조에서','8d6e2f15651ace41f179fb1b d549a85db74eed8bf179fb1b 53af3963b7c6d55df179fb1b 52e9e26bc112b0efabf7d4e3');
prefix('｢국가배상법｣ 제2조의 배상책임은','35c2157c8ed8d645f179fb1b');
prefix('｢국가배상법｣ 제2조에 따른 배상에서','b82567929d6232b5f179fb1b');
prefix('｢국가배상법｣ 제5조에 따르면','91191a20ba1f4a40d29a3a0a');
prefix('｢국가배상법｣상','489fd55b41b68a3e01893347');
prefix('｢행정기본법｣상','7bb1c8a136fba2634be92cfe');
prefix('집행정지의 요건인','8a53d10e0659914d5536ef38');
prefix('행정소송에서 집행정지는','2891e424147ab74b5536ef38');
prefix('｢행정심판법｣상','c47e6cbe9cc6be6da1fbe28c');
caseLabel('도로점용허가에 붙은 공원부지 기부채납 조건','','b116f17d652ed028a57f0f43');
prefix('｢건축법｣상 이행강제금은','fb6ccb6b7de2a67d18c5b1e6');
prefix('｢건축법｣상','b3409a68e20914b718c5b1e6');
caseLabel('공공기관의 정보공개 원칙과 비공개 근거','','b08f4e8bc9f0752da256ca9e e08ea5d93b8ddddba256ca9e 2a9d4af7b6028769a256ca9e 4b4c4dc04e11c533a256ca9e');
prefix('공무수탁사인은','25813f11934cddd49d2b3f8b');
prefix('｢국가배상법｣ 제2조에 따르면','a0c7c09b137f4e76abf7d4e3');
caseLabel('甲의 영업정지와 乙의 건축허가 거부','','cd90832ce9cccae0021db468 f894f994db94fbf7021db468 8c615d59e8b2a17e021db468 51f9c3be89a5bc9c021db468');
caseLabel('중앙선 침범 사고와 눈 내린 직후의 빙판길 사고','','f26de97bfdfb6814b1bc2eb9 7a4440083414cf32b1bc2eb9 f7a77931c2d3d4d1b1bc2eb9 6f9dab6ae0aa5a0bb1bc2eb9');
caseLabel('위임 범위를 벗어나 입법예고 없이 추가한 허가요건','','3d6fd5bb7bd38e42233d05f3 ad792c86c2a6bec9233d05f3 e74cc7b73c93ffaf233d05f3 f8f53de874f3aef4233d05f3');
caseLabel('하자 있는 영업양도계약과 乙의 지위승계신고','','da2ed866400a20628b006d51 0002bb7b25038ef48b006d51 0585f0abce39f64f8b006d51 61584a223848bee18b006d51');
caseLabel('지자체 관리 도로의 낙하물로 손해를 입은 甲','','ed3026cdcbfc86058b006d51 574aa30f30fa87508b006d51 6c7a0c70be8e9e208b006d51 34d137b9f337781f8b006d51');
caseLabel('이사회 없이 선임한 사립학교 임원의 취임승인','','774dae28d605ee458b006d51 892a45a3490accf28b006d51 48a1d30325b966d08b006d51 e2dc481bffb557d28b006d51');
caseLabel('토지형질변경허가 거부처분의 취소판결 확정','','41f35a106280ab9a8b006d51 9734539f50764dc78b006d51 fc3d3ecab81385728b006d51 100237c26ba368848b006d51');
caseLabel('한 개의 노선면허를 두고 경쟁한 두 항공사','','cf3cf59411e0ec398b006d51 8904023b45f2ac3a8b006d51 0fd0654305a500b88b006d51 94b4448fc652be388b006d51');
caseLabel('청소년에게 주류를 판매한 甲의 영업허가 취소','','ca9823466eea39a58b006d51 afa1646ca6aaa43b8b006d51 d4caaaa6a345f3028b006d51 74793bfefdbba8728b006d51');
caseLabel('甲이 乙에 관한 정보를 사본으로 공개해 달라고 청구한 경우','','c0193155536e29ad8b006d51 f1a3c02fae290b198b006d51 134bd63da10961388b006d51 67617cf69755d4bf8b006d51');
caseLabel('토지형질변경허가가 의제되는 건축허가 신청','','20b306e8d292740f8b006d51 4ed9240d5e3ad18e8b006d51 1305c3dba8d13ed48b006d51 988b5ece042efc3a8b006d51');
caseLabel('공매 후 1년이 지나 하자를 발견한 甲의 두 가지 소송','','8827c02902be5f728b006d51 f0d3551a36e313288b006d51 44dde682c7bf0f208b006d51 f4880e866bde79018b006d51');
caseLabel('교도소장이 변호사에게 보내는 서신을 검열한 경우','','b082e0f8410cb7968b006d51 2e3546b66c5957c58b006d51 657924c9cb113d768b006d51 9d8c4e76057422468b006d51');
caseLabel('하천점용허가의 기한과 저류시설 기부채납 부담','','f8fe82c7342f8cd68b006d51 494b407756c6fbfa8b006d51 4272b88ebb0d09968b006d51 b2e2150167718f588b006d51');
caseLabel('운송사업자 甲의 사업정지를 갈음하는 과징금','','56e1fc8600b343d98b006d51 832c26d9313c750e8b006d51 916763a1d5ba36338b006d51 123a8fd0e4382afc8b006d51');
caseLabel('A 행정청의 처분에 대해 B 위원회에 심판을 청구한 甲','','2f17128103e39aa28b006d51 5e72913ece1ad4908b006d51 090094e2baa423198b006d51 e85a2c3e4e8034108b006d51');
caseLabel('구의회 제명의결에 불복한 의원 甲','','da39894bb133f5178b006d51 0e009d22454ef2488b006d51 5d8523b6b1db78058b006d51 b0e9d0697bac8ef58b006d51');
caseLabel('과징금 감액 후 부과권한이 A에서 B로 승계된 경우','','dcc599ba6931f6db8b006d51 8f9f16b32872fc618b006d51 42ba0e3eef9f90c08b006d51 297d86a7936efa388b006d51');
caseLabel('면허취소 소송 중 행정청이 새 사유를 주장한 경우','','365bf8845d12907b8b006d51 3cbc6f7abda70bda8b006d51 10fae496af4563ed8b006d51 1f6bfe64072a647c8b006d51');
caseLabel('교수회 표결 없이 학장이 학생 징계를 변경한 경우','','83590d2733c11cab8b006d51 8acdb6deead255688b006d51 993bc76126424f6e8b006d51 9a4df648d66cb13e8b006d51');
caseLabel('유흥주점 영업허가에 붙은 주차공간 확보 조건','','bf5870c7c5005e5a8b006d51 8697b4c6241af4d48b006d51 c3d7d04331003fa28b006d51 443afc823d544eb58b006d51');
caseLabel('건축허가에 붙은 도로상 자재 불법적치 금지 조건','','6e90c409e6565ff88b006d51 b00b4dd0503d03468b006d51 af5f2ab0317ef08e8b006d51');
caseLabel('영업 개시 후 학교환경위생정화구역 지정과 허가 취소','','6450e0f7ba5b12518b006d51 53eb1db073d7ff7f8b006d51 3f9f0b036221e94b8b006d51 cfdfc7bc53cc465e8b006d51');
caseLabel('갑의 개인택시운송사업면허 신청','','7d225cfe9efbe9848b006d51 f9781a9b2690e7f98b006d51 bc799b26c6fc18948b006d51 367ad197aaea98fa8b006d51');
caseLabel('사찰로 가는 길에 차단기를 설치한 토지 매수인','','ef98a9ee0742928c8b006d51 c17c769b6803a2538b006d51 c8b92e64c63618038b006d51 88db8498cb8733bb8b006d51');
caseLabel('재판이 진행 중이라는 이유로 정보공개를 거부한 경우','','c1f5f71e79e24b5c8b006d51 bb220ba33c4392758b006d51 52d74f48d269c0928b006d51 ee6867fa39a66ac48b006d51');
caseLabel('개별공시지가에 따른 과세와 토지대장 변경 신청','','d2c166e57d4b889d8b006d51 dcdd39bc996106ec8b006d51 6dcfdd40c7a981be8b006d51 824fb1de1414cbc88b006d51');
caseLabel('공장 오염에 대한 주민들의 조치 요청과 시장의 부작위','','0360d19bf4ec3447611e5de1 cd69e2890d63faac611e5de1 e19a67291f88b390611e5de1 efaa45a0152619fb611e5de1');
caseLabel('영업정지가 과징금으로 변경된 사례','판례상 甲이 취소소송을 적법하게 제기하려면','19e04a24ce27aa47b9698333 c2635525916922a8b9698333 5c4e78b30ddba8e0b9698333 17f41145323043b0b9698333');
caseLabel('제시된 네 가지 행정법 원칙 (가)~(라)','','7bb2cd2dfec2bddd70a84046 2873f2e165a7f40870a84046 80d6f3b74598f6d970a84046 8003f099c5df2ee970a84046');
prefix('당사자소송은','8a37577c339322f548c699d7 715d17e2661cd86048c699d7');
prefix('대집행의','d78ec053c368e4e32f05e0f9');
caption('법치행정의 원칙','8749dce10b5ea818dd0b1e65 3ff1de3611039067dd0b1e65 d122fc90f05388aadd0b1e65 71aefacb7a5e643fdd0b1e65');
caption('사인의 경제활동에 대한 행정청의 규제 방식','763f9f582f4239755e77088c 8233f3d434b120a65e77088c 4ac8f5d0d1919ba45e77088c 5c60a45a75a3565d5e77088c');
prefix('사정판결과 관련하여','6bfc3be318a922c8c3e99eaa 9a3f240a8b3b22a6c3e99eaa');
prefix('사정판결을 하려면','4d56f2feca3221f6c3e99eaa 22fbe6a5a00473bfc3e99eaa 3d019fda3c1507ce40aef1b6 01075f27e76bf48d40aef1b6');
prefix('신뢰보호원칙을 적용할 때','379a6633415d201144ce0be6');
prefix('허가에 관한 전통적 견해에 따르면','7f567ff7c7ea246b91d16304 60f9a81ea8fa483591d16304 e019f8d17e99ef3591d16304 a9dd9ec3b611a1f991d16304');
prefix('집중효란','ec8b789c17d46dcff9f3582d');
prefix('집중효는','527439449265277ff9f3582d ea7d5c93a0958197f9f3582d bb099697dfdaa396f9f3582d');
prefix('취소소송에서','73465700e66feae76ccd2c69 ef46565061a0de454dcedebe');
prefix('취소소송의','c9459d000632d78d690e1c30');
expand('판례는 기판력의','판례는 취소판결의 기판력의','695dd632be2351c61812ad3c');
prefix('통고처분은','3c77019b968071cfe4cd8194');
prefix('항고소송에서 판결의','5103b2f5cdd2d739cba9554d');
prefix('행정규칙이','3dda24ca7df01d1d9a85a05c');
caption('공공기관의 정보공개에 관한 법률의 적용','a8000cfe1cea0040409ade55 f43a0a8eba1e280d409ade55 c7761474567e7fdb409ade55 e66917dde6f041d3409ade55');
prefix('행정법규의 양벌규정에서','a568b974b86829e50c351f10');
prefix('행정소송에서','75830f8ceba0c821aaf712d4 3f59469f582cd86fa755d283 b43882b39b832ce5ef10e35c');
prefix('｢행정소송법｣에 따르면','b844b53843fa6d0664e75053');
prefix('행정심판에서','23c0a268bf62ebcafa7a0537');
prefix('행정절차법령에 따르면','5f2dbd48bb7a799912898afb');
prefix('행정처분의','450699dfc617f99adfaaffa0');
expand('판례는 예산부족은','판례는 ｢국가배상법｣ 제5조에 따른 배상에서 예산부족이','304189df46b686c8fb6f0532');
prefix('판례는','b4a329d4a06cd4c2ad985909 758c77163d102c44ad985909 e3c0470127c754a4e18669ac');
prefix('｢행정조사기본법｣에 따르면','55fd12c70682ddf8b5d67bbe');
expand('｢국제징수법｣상','｢국세징수법｣상','97010516507f01e863a7484f');
