import assert from 'node:assert/strict';

// Reconstruct every printed position from the visible table. Repeated question
// numbers are scoped to the selected subject, while data-to stays absolute.
export async function checkScreenKey(page,selector,subjects,answers){
  const downloads=[],track=file=>downloads.push(file.suggestedFilename());
  page.on('download',track);
  try{
    const opener=page.locator(selector);
    await opener.click();
    const reader=page.locator('.mock-reading[data-overview]'),grid=reader.locator('#mock-answers');
    await grid.waitFor();
    assert.equal(await reader.locator('h2').innerText(),'정답표');
    assert.equal(await reader.locator('.review-page').isVisible(),false);
    assert.equal(await reader.locator('.read-navigation').isVisible(),false);
    const size=answers.length/subjects.length;
    for(const [i,subject] of subjects.entries()){
      if(subjects.length>1)await reader.locator('[data-read-subject="'+subject+'"]').click();
      assert.equal(await grid.getAttribute('aria-label'),subject+' 정답표');
      await grid.locator('b').filter({hasText:'…'}).first().waitFor({state:'detached'});
      const cells=await grid.locator('button').evaluateAll(buttons=>buttons.map(b=>[
        Number(b.dataset.to),b.getAttribute('aria-label').split(' · ')[0],b.querySelector('b').textContent]));
      assert.deepEqual(cells,answers.slice(i*size,(i+1)*size).map((answer,j)=>
        [i*size+j+1,subject+' '+(j+1)+'번',String(answer)]));
      assert.ok(await grid.evaluate(g=>g.scrollWidth<=g.clientWidth+1));
    }
    assert.equal(await reader.locator('.review-page canvas,.review-page .reading-answer,.review-page .lesson-content').count(),0);
    await reader.locator('[data-review-back]').click();
    await opener.waitFor();
    assert.ok(await opener.evaluate(b=>document.activeElement===b));
    assert.deepEqual(downloads,[]);
  }finally{page.off('download',track)}
}
