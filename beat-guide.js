// 'sam' is an index relative to the full beat array, including across tempo changes.
// Selections never change the saved analysis. Reset restores the original pulse.
export function buildGuide(score,manual,duration,catalogue){
  const bpm=manual.bpm||score?.bpm
  const beats=manual.bpm?Array.from({length:Math.ceil(duration*manual.bpm/60)},(_,i)=>i*60/manual.bpm):[...score?.beats||[]]
  let sam=manual.sam??score?.sam
  if(manual.origin!=null&&beats.length){
    // Slide the actual pulse grid onto the tapped sam, retaining rubato.
    let best=0
    for(let i=1;i<beats.length;i++)if(Math.abs(beats[i]-manual.origin)<Math.abs(beats[best]-manual.origin))best=i
    const offset=manual.origin-beats[best]
    for(let i=0;i<beats.length;i++)beats[i]+=offset
    sam=best
  }
  const groups=!manual.name&&score?.sections?.length?score.sections:
    [{start:0,bpm,sam,taal:manual.name||score?.taal}]
  const regions=groups.map(s=>({...s,taal:catalogue.find(t=>t.name===s.taal),bpm:manual.bpm||s.bpm||bpm}))
  const hits=[]
  let k=0
  for(let i=0;i<beats.length;i++){
    while(k+1<regions.length&&beats[i]>=regions[k+1].start)k++
    const region=regions[k],t=region.taal
    if(!t||!region.bpm||region.sam==null)continue
    const pattern=t.patterns[manual.variation??region.variant??0]||t.patterns[0]
    const unit=t.unit||1,period=60/region.bpm
    const delta=beats[i+1]-beats[i]
    const length=(delta>0&&delta<period*1.8?delta:period)/unit
    for(let j=0;j<unit;j++){
      const cell=(((i-region.sam)*unit+j)%pattern.cells.length+pattern.cells.length)%pattern.cells.length
      const time=beats[i]+j*length
      if(time>=0&&time<duration)hits.push({time,cell,bol:pattern.cells[cell],duration:length})
    }
  }
  return {regions,hits}
}
