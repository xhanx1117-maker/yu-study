// Two separately published PDFs render identically to their catalog originals
// on every page, including all numbered choices. Pin the final-key and text
// assets too, so a later catalog revision requires its own comparison.
const editions=new Map([
  ['81b4362177de6effb78646a280c3c9da13b3fd3eca4f7a8d1dee6548b967c581',{
    id:'PRB-6C5CE2BEBEBFAF30',examId:'EXM-2026-08',exam:'국가직',form:'가',date:'2026-04-04',
    pdfHash:'ca0979d34bcd224d20b06cbe28c9514881af05501f80befb7bd2feec62a4d960',
    contentHash:'3e1f33fefd994980ec79f83a70a85a0873ee8ce03808d9c09f8a7291badf5ce8',
    answerHash:'74e0fdc70783174ab05bc394a4846d2f28ce5ec9630ba30d7be8def24fc7473b'
  }],
  ['01e019a5b2971c4de23d7f6c059a36134d4d6e9f7e36048e008b315d81dc3ec2',{
    id:'PRB-F706053B335FE266',examId:'EXM-2026-33',exam:'지방직',form:'D',date:'2026-06-20',
    pdfHash:'84bf3674c3b902c8492931d6c7a7e45ec07e597c9aa29e300a656a1e58e6398b',
    contentHash:'27d5ba9d63f57c004f3dc6a98dfd9d9853e2698c94b39cd7f8353b454d393bac',
    answerHash:'8b07f665714bb8ba81352d748f10fe5dac2bd76edd3d173db7b9cb73d8df19a5'
  }]
]);

export const printedEdition=hash=>editions.get(hash);
export function agreesWithPrintedEdition(edition,identity,paper){
  return paper.id===edition.id&&paper.examId===edition.examId&&paper.form===edition.form&&
    paper.contentHash===edition.contentHash&&paper.pdfHash===edition.pdfHash&&paper.answerHash===edition.answerHash&&
    paper.subject==='행정법'&&paper.year==='2026'&&paper.exam===edition.exam+' 9급'&&paper.count===20&&
    paper.available===20&&!paper.track&&identity.subject===paper.subject&&identity.year===paper.year&&
    identity.exam===edition.exam&&(!identity.grade||identity.grade==='9급')&&
    identity.forms.every(form=>form===edition.form)&&(!identity.date||identity.date===edition.date)&&
    (!identity.schedule||identity.schedule==='정규')&&!identity.cohort&&!identity.rank&&
    (!identity.agency||identity.agency==='인사혁신처')&&
    (!identity.round||identity.round==='1')&&(!identity.recruitmentYear||identity.recruitmentYear===paper.year);
}
