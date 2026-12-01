// Generate an editable native Excel workbook using the approved OOXML layout.
// @ts-ignore Existing bundled JSZip, also used by worker roster export.
import JSZip from './workers/roster-zip';
import {parts, summaryStyles, summaryHeights, unitStyles} from './site-export-template';
type Cell = string | number | null | undefined;
type Row = Cell[];
type Input = {name:string; summary:Row[]; daily:Row[]; dailyTotal:Row; people:Row[]; workerCount:number; disposal:Row[]; scrap:Row[]; extra:Row[];};
const esc = (v:unknown) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const num = (v:Cell) => Number(v || 0);
const fmt = (v:Cell) => num(v).toLocaleString('ja-JP',{maximumFractionDigits:10});
const col = (i:number) => String.fromCharCode(65+i);
type Unit = 'money' | 'day' | 'hour';
const styled = (base:number,v:Cell,unit?:Unit) => typeof v==='number' && unit ? (unitStyles[`${base}:${unit}${Number.isInteger(v)?'Int':'Dec'}`] ?? base) : base;
// Monetary values embedded in multiline daily report cells use rich text for negative amounts only.
const inline = (v:Cell, monetaryText=false) => {
  const text=String(v??'');
  const pattern=/((?:レギュラー|ETC|駐車場|雑費)\(円\)：)(-\d[\d,]*(?:\.\d+)?円)/g;
  if(!monetaryText) return `<is><t xml:space="preserve">${esc(text)}</t></is>`;
  let last=0, runs='';
  for(const m of text.matchAll(pattern)){
    const begin=m.index!+m[1].length;
    runs+=`<r><t xml:space="preserve">${esc(text.slice(last,begin))}</t></r><r><rPr><rFont val="Meiryo UI"/><color rgb="FFFF0000"/><sz val="9"/></rPr><t xml:space="preserve">${esc(m[2])}</t></r>`;
    last=begin+m[2].length;
  }
  return runs?`<is>${runs}<r><t xml:space="preserve">${esc(text.slice(last))}</t></r></is>`:`<is><t xml:space="preserve">${esc(text)}</t></is>`;
};
const row = (r:number, values:Row, styles:number[], height:number, units:Partial<Record<number,Unit>>={}, monetaryText:number[]=[]) => `<row r="${r}" ht="${height}" customHeight="1">${styles.map((s,i)=>{const v=values[i];const ref=col(i)+r;const start=`<c r="${ref}" s="${styled(s,v,units[i])}"`;return v==null||v===''?`${start}/>`:typeof v==='number'&&Number.isFinite(v)?`${start}><v>${v}</v></c>`:`${start} t="inlineStr">${inline(v,monetaryText.includes(i))}</c>`;}).join('')}</row>`;
const lines = (v:Cell,w:number) => String(v??'').split(/\r?\n/).reduce((s,x)=>s+Math.max(1,Math.ceil(Array.from(x).reduce((n,c)=>n+(/[^\x00-\x7F]/.test(c)?2:1),0)/Math.max(1,w-2))),0);
const height = (values:Row,widths:number[], min=24) => Math.min(409,Math.max(min, ...values.map((v,i)=>lines(v,widths[i]||15)*13+8)));
const merge = (refs:string[]) => refs.length?`<mergeCells count="${refs.length}">${refs.map(x=>`<mergeCell ref="${x}"/>`).join('')}</mergeCells>`:'';
const sheet = (index:number, rows:string[], lastCol:string, merges:string[], filter?:string, noChart=false) => {
  let xml=parts[`xl/worksheets/sheet${index}.xml`].replace(/<dimension\b[^>]*\/>/,`<dimension ref="A1:${lastCol}${rows.length}"/>`).replace(/<sheetData\s*\/>/,`<sheetData>${rows.join('')}</sheetData>${filter?`<autoFilter ref="${filter}"/>`:''}${merge(merges)}`);
  if(noChart) xml=xml.replace(/<drawing\b[^>]*\/>/,'');
  return xml;
};
const titleStyles=(n:number)=>[70,...Array(n-1).fill(71)];
const headerStyles=(n:number)=>Array(n).fill(75);
const totalStyles=(n:number)=>[...Array(n-1).fill(82),86];
export async function buildSiteWorkbook(input:Input):Promise<Uint8Array> {
  const zip=new JSZip();
  const s=input.summary;
  // All values originate in the unchanged application calculations.
  const contract=num(s[8][1]), total=num(s[9][1]), remaining=num(s[10][3]);
  const expense=s.slice(13,23).map(x=>[x[0],num(x[1]),num(x[2])] as Row);
  const expenseSum=expense.reduce((a,x)=>a+num(x[1]),0);
  const chartOK=contract>0&&remaining>=0&&expense.every(x=>num(x[1])>=0)&&Math.abs(expenseSum+remaining-contract)<0.005&&Math.abs(expenseSum-total)<0.005;
  const summary:Row[]=Array.from({length:32},()=>Array(6).fill(''));
  const put=(r:number,c:number,v:Cell)=>{summary[r-1][c-1]=v;};
  put(1,1,s[0][0]);put(3,1,'【現場概要】');put(3,4,'【経費内訳】');put(3,5,'金額');put(3,6,'構成比');
  [[s[3][0],s[3][1]],[s[3][2],s[3][3]],[s[4][0],s[4][1]],[s[4][2],s[4][3]],[s[5][0],s[5][1]],[s[5][2],s[5][3]]].forEach((x,i)=>{put(i+4,1,x[0]);put(i+4,2,x[1]);});
  put(11,1,'【収支サマリー】');
  [[s[8][0],s[8][1]],[s[8][2],s[8][3]],[s[9][0],s[9][1]],[s[9][2],s[9][3]],[s[10][0],s[10][1]],[s[10][2],s[10][3]]].forEach((x,i)=>{put(i+12,1,x[0]);put(i+12,2,x[1]);});
  [...expense,s[23]].forEach((x,i)=>{for(let j=0;j<3;j++)put(i+4,j+4,x[j]);});
  put(19,4,'請負金額に対する内訳（円）');['項目','金額','請負比'].forEach((v,i)=>put(20,i+4,v));
  const slices=[...expense.map(x=>[x[0],x[1]] as Row),['残額（スクラップ除く）',remaining]];
  [...slices,['請負金額',contract]].forEach((x,i)=>{put(21+i,4,x[0]);put(21+i,5,x[1]);put(21+i,6,contract>0?num(x[1])/contract:'');});
  if(!chartOK){put(19,1,'円グラフ表示対象外');put(20,1,contract<=0?'請負金額が未登録または0円です。':remaining<0?'経費が請負金額を超えています。':'負の経費または集計差があるため円グラフを表示できません。');put(22,1,'実際の金額・残額は右の表で確認してください。');}
  const summaryRows=summary.map((v,i)=>row(i+1,v,summaryStyles[i+1]||[0,0,0,0,0,0],i===3?Math.max(summaryHeights[4]||20,height(v,[24,29,3,24,16,11],20)):summaryHeights[i+1]||20,{...(i+1>=4&&i+1<=14||i+1>=21?{4:"money" as const}:{}),...([12,14,15,16,17].includes(i+1)?{1:"money" as const}:{})}));
  const sm=['A1:F1','A3:B3','A11:B11','D19:F19'];if(!chartOK)sm.push('A19:B19','A20:B21','A22:B23');
  const sheets=[sheet(1,summaryRows,'F',sm,undefined,!chartOK)];
  // Each daily report is a single row; group related fields without dropping values.
  const combine=(x:Row):Row=>[...x.slice(0,5),[x[5],x[6]?'自社重機：'+x[6]:''].filter(Boolean).join('\n'),x[7],`軽油(L)：${fmt(x[8])}\nレギュラー(円)：${fmt(x[9])}円\n宇野気 軽油(L)：${fmt(x[10])}\n宇野気 レギュラー(L)：${fmt(x[11])}`,`ETC(円)：${fmt(x[12])}円\n駐車場(円)：${fmt(x[13])}円\n${x[14]?'雑費名：'+x[14]+'\n':''}雑費(円)：${fmt(x[15])}円`,x[16],x[17]];
  const dh=['日付','職長','作業者','職種・人数','外注','リース・自社重機','車両','燃料','その他経費','作業内容','日報原価概算（円）'];
  const dw=[13,8,21,18,16,55,12,23,19,25,16];
  const dr=[row(1,['日報一覧'],titleStyles(11),31),row(2,dh,headerStyles(11),25)];
  input.daily.forEach(x=>{const v=combine(x);dr.push(row(dr.length+1,v,[78,78,78,78,78,78,78,78,78,78,80],height(v,dw,51),{10:"money"},[7,8]));});
  const dt=combine(input.dailyTotal);dr.push(row(dr.length+1,dt,totalStyles(11),height(dt,dw,51),{10:"money"},[7,8]));
  sheets.push(sheet(2,dr,'K',['A1:K1'],`A2:K${Math.max(2,dr.length-1)}`));
  const pr=[row(1,['人員・外注集計'],titleStyles(4),34),row(2,[],[],10)];const pm=['A1:D1'];
  input.people.forEach((v,i)=>{let st=[78,78,78,80],h=height(v,[15,12,16,19],24);const r=pr.length+1;
    if(i===0||i===input.workerCount+4){st=Array(4).fill(87);h=30;pm.push(`A${r}:D${r}`);}
    else if(i===1||i===input.workerCount+5){st=headerStyles(4);h=25;}
    else if(i===input.workerCount+2){st=[82,83,83,83];h=27;}
    else if(i===input.workerCount+3){st=[];h=10;}
    else if(i===input.people.length-1){st=totalStyles(4);h=27;}
    else if(i< input.workerCount+2){st=[93,94,94,94];}
    pr.push(row(r,v,st,h,i>=2&&i<=input.workerCount+2?{1:"day",3:"hour"}:i>=input.workerCount+6?{3:"money"}:{}));});
  sheets.push(sheet(3,pr,'D',pm));
  const table=(index:number,name:string,headers:Row,source:Row[],widths:number[],body:number[],isSubtotal:(v:Row)=>boolean=()=>false)=>{
    const n=headers.length,last=col(n-1);const rs=[row(1,[name],titleStyles(n),34),row(2,[],[],10),row(3,headers,headerStyles(n),25)];
    source.forEach((v,i)=>{const isTotal=i===source.length-1||isSubtotal(v);rs.push(row(rs.length+1,v,isTotal?totalStyles(n):body,height(v,widths,27),{[n-1]:"money"}));});
    return sheet(index,rs,last,[`A1:${last}1`],`A3:${last}${Math.max(3,rs.length-1)}`);
  };
  // Source retains month for grouping; only redundant display column is omitted.
  sheets.push(table(4,'処分費集計',['処分場','日付','品目','数量','単位','確定金額'],input.disposal.slice(1).map(x=>[x[0],x[2]||x[1],x[3],x[4],x[5],x[6]]),[18,15,14,8,7,20],[96,96,96,104,96,105]));
  sheets.push(table(5,'スクラップ集計',['スクラップ場','日付','品目','数量','単位','売却金額'],input.scrap.slice(1).map(x=>[x[1]||x[0],x[2]||((x[1]||'').toString().includes('月計')?x[0]:''),x[3],x[4],x[5],x[6]]),[24,15,15,24,13,18],[78,78,78,94,78,80],v=>String(v[0]).includes('（月計）')));
  sheets.push(table(6,'その他経費',['日付','区分','内容','金額'],input.extra,[16,11,13,12],[96,96,96,102]));
  for(const [path,xml] of Object.entries(parts)){
    if(/^xl\/worksheets\/sheet\d+\.xml$/.test(path))continue;
    if(!chartOK&&(/xl\/(drawings|charts)\//.test(path)||path==='xl/worksheets/_rels/sheet1.xml.rels'))continue;
    let value=xml;
    if(path==='[Content_Types].xml'&&!chartOK)value=value.replace(/<Override\b[^>]*PartName="\/xl\/(?:drawings|charts)\/[^>]*\/>/g,'');
    if(path==='xl/charts/chart1.xml'){
      const points=(i:number)=>slices.map((x,j)=>`<c:pt idx="${j}"><c:v>${esc(x[i])}</c:v></c:pt>`).join('');
      value=value.replace(/<c:strCache>.*?<\/c:strCache>/s,`<c:strCache><c:ptCount val="11"/>${points(0)}</c:strCache>`).replace(/<c:numCache>.*?<\/c:numCache>/s,`<c:numCache><c:formatCode>#,##0&quot;円&quot;;[Red]-#,##0&quot;円&quot;;0&quot;円&quot;</c:formatCode><c:ptCount val="11"/>${points(1)}</c:numCache>`);
    }
    zip.file(path,value);
  }
  sheets.forEach((xml,i)=>zip.file(`xl/worksheets/sheet${i+1}.xml`,xml));
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
export async function downloadSiteWorkbook(input:Input){
  const bytes=await buildSiteWorkbook(input);const blob=new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`${input.name.replace(/[\\/:*?"<>|]/g,'_')}_現場完了集計.xlsx`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
