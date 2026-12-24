import type {ownerPlan,GuideStep} from './owner-plan';
export function guidedParams(s:GuideStep){return {...s.params,gdGuide:s.key};}
export function following(plan:ReturnType<typeof ownerPlan>,after:string){
 if(plan.partial)return;
 const steps=plan.steps,idx=steps.findIndex(s=>s.key===after);
 if(idx<0&&after!=='site'&&after!=='signup')return;
 if(idx>=0&&!['done','wait','hidden'].includes(steps[idx].state))return;
 return steps.find((s,i)=>i>idx&&(s.state==='todo'||s.state==='fix'));
}
