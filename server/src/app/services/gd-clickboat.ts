type Rental={ref:string,first:string,last:string,duration:number,gross:number,net:number,paid:string};
export type ClickData={listing:string,rows:Rental[]};
function fail():never{throw Error('invalid_csv');}
function date(s:string){
 const m=/^(\d\d)\/(\d\d)\/(20\d\d)$/.exec(s);
 if(!m)return fail();
 const k=m[3]+'-'+m[2]+'-'+m[1];
 if(!Number.isFinite(Date.parse(k))||new Date(k).toISOString().slice(0,10)!==k)fail();
 return k;
}
function cents(s:string){
 if(!/^\d{1,8}([.,]\d{1,2})?$/.test(s))fail();
 const [a,b='']=s.split(/[.,]/);
 return Number(a)*100+Number(b.padEnd(2,'0'));
}
// Click&Boat FR revenue export. Respect quoted titles, doubled quotes and CRLF.
export function clickCsv(csv:string,filter:string){
 if(typeof csv!=='string'||csv.length>500000)fail();
 csv=csv.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n';
 const sep=csv.startsWith('"N° location";')?';':',';
 const lines:string[][]=[];
 let row:string[]=[],field='',quoted=false,closed=false;
 for(let i=0;i<csv.length;i++){
  const c=csv[i];
  if(quoted){
   if(c!=='"')field+=c;
   else if(csv[i+1]==='"'){field+='"';i++;}
   else{quoted=false;closed=true;}
  }else if(c===sep||c==='\n'){
   row.push(field.trim());field='';closed=false;
   if(row.length>9)fail();
   if(c==='\n'){if(row.length>1||row[0])lines.push(row);row=[];}
  }else if(closed)fail();
  else if(c==='"'){if(field)fail();quoted=true;}
  else field+=c;
 }
 if(quoted||lines.length<2||lines.length>3001||lines.shift()?.join('|')!=='N° location|Titre annonce|Début de la location|Fin de la location|Durée (jours)|Montant brut (€)|Montant net (€)|Virement|Pays du bateau')fail();
 const listings=new Map<string,string>(),rows=new Map<string,Rental>();
 for(const fields of lines){
  const [ref,title,start,end,d,g,n,p]=fields;
  const id=/^#(\d{1,16})\s*-/.exec(title||'')?.[1];
  if(fields.length!==9||!id||title.length>500||!/^\d{1,18}$/.test(ref))return fail();
  listings.set(id,title);
  if(filter&&filter!==id)continue;
  const first=date(start),last=date(end),duration=Number(d.replace(',','.'));
  const span=1+(Date.parse(last)-Date.parse(first))/86400000;
  if(span<1||span>366||!/^\d{1,3}([.,][05])?$/.test(d)||duration<=0||Math.ceil(duration)!==span)fail();
  const r={ref,first,last,duration,gross:cents(g),net:cents(n),paid:p?date(p):''};
  if(r.net>r.gross)fail();
  const k=id+'-'+ref;
  if(rows.has(k)&&JSON.stringify(rows.get(k))!==JSON.stringify(r))fail();
  rows.set(k,r);
 }
 if(!rows.size)fail();
 const choices=Array.from(listings,([id,title])=>({id,title}));
 return {choices,listing:filter||(choices.length===1?choices[0].id:''),rows:Array.from(rows.values())};
}
export function clickSummary(data:ClickData){
 const rows=data.rows.slice().sort((a,b)=>b.first.localeCompare(a.first)||a.ref.localeCompare(b.ref));
 let gross=0,net=0,paid=0;
 for(const r of rows){gross+=r.gross;net+=r.net;if(r.paid)paid+=r.net;}
 return {listing:data.listing,rows,gross,net,paid,fees:gross-net,half:rows.filter(r=>r.duration%1).length};
}
