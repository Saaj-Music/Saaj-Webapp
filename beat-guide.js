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
  const regions=groups.map(s=>({...s,taal:catalogue.find(t=>t.name===s.taal),bpm:manual.bpm||s.bpm||bpm,
    sam:manual.origin!=null||manual.sam!=null?sam:s.sam}))
  // Native analysis already timed the subdivisions and checked variation
  // changes across complete cycles. Rebuilding from a single phase would
  // erase those changes and can add strokes where the recording fell silent.
  const override=manual.name!=null||manual.variation!=null||manual.bpm!=null||manual.origin!=null||manual.sam!=null
  if(!override&&Array.isArray(score?.hits))return alignedGuide(regions,score.hits,duration)
  const hits=[]
  let k=0
  for(let i=0;i<beats.length;i++){
    while(k+1<regions.length&&beats[i]>=regions[k+1].start)k++
    const region=regions[k],t=region.taal
    if(!t||!region.bpm||region.sam==null)continue
    const pattern=t.patterns[manual.variation??region.variant??0]||t.patterns[0]
    const unit=t.unit||1,period=60/region.bpm
    // A half-matra sam in the detected taal can become a whole-matra
    // pattern when the player chooses another taal. Snap to a valid cell.
    const rotation=Math.round(region.sam*unit)
    const delta=beats[i+1]-beats[i]
    const length=Math.min(duration-beats[i],delta>0?Math.min(delta,period*1.65):period)/unit
    for(let j=0;j<unit;j++){
      const cell=((i*unit+j-rotation)%pattern.cells.length+pattern.cells.length)%pattern.cells.length
      const time=beats[i]+j*length
      if(time>=0&&time<duration)hits.push({time,cell,bol:pattern.cells[cell],duration:length})
    }
  }
  return {regions,hits}
}

// Split the display at the same variation boundaries as the sounding bols.
// Keep original sections and timings untouched so resetting a manual choice
// can always restore the detected performance.
function alignedGuide(regions,strokes,duration){
  const hits=[],aligned=[]
  let i=0
  for(const [index,section] of regions.entries()){
    const next=regions[index+1]
    let region={...section}
    aligned.push(region)
    const end=Math.min(duration,section.end??Infinity,next?.start??Infinity)
    while(i<strokes.length&&strokes[i].time<end){
      const hit=strokes[i++]
      if(!region.taal||hit.time<section.start||hit.duration<=0)continue
      if(hit.variant!=null&&hit.variant!==region.variant&&region.taal.patterns[hit.variant]){
        if(hit.time>region.start){
          region.end=hit.time
          region={...section,start:hit.time}
          aligned.push(region)
        }
        region.variant=hit.variant
      }
      hits.push(hit)
    }
  }
  return {regions:aligned,hits}
}
