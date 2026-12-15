import {AfterViewInit, ChangeDetectorRef, Component, ElementRef, Input, OnChanges, OnDestroy, ViewChild} from '@angular/core';

@Component({
 selector:'gd-site-summary',
 standalone:true,
 template:`
  <div #frame [id]="region" [class.expanded]="expanded">
   <div #copy><h3>{{title || 'Sans titre personnalisé'}}</h3><p>{{intro}}</p></div>
  </div>`,
 styles:[`
  :host{display:block;min-width:0;line-height:1.55}
  :host > div{height:4.65em;overflow:hidden}
  :host > div.expanded{height:auto;min-height:4.65em}
  h3,p{font:inherit;margin:0;padding:0;white-space:pre-wrap;overflow-wrap:anywhere}
  h3{color:#173b36;font-weight:600}
  p{color:#51665e}
 `]
})
export class SiteSummaryComponent implements AfterViewInit,OnChanges,OnDestroy{
 @Input() title='';
 @Input() intro='';
 @Input() region='';
 @ViewChild('frame') frame!:ElementRef<HTMLElement>;
 @ViewChild('copy') copy!:ElementRef<HTMLElement>;
 expanded=false;
 clipped=false;
 private observer?:ResizeObserver;
 constructor(private cd:ChangeDetectorRef){}
 ngOnChanges(){this.expanded=false;}
 ngAfterViewInit(){
  if(typeof ResizeObserver==='undefined'){this.expanded=true;return;}
  this.observer=new ResizeObserver(()=>this.measure());
  this.observer.observe(this.frame.nativeElement);
  this.observer.observe(this.copy.nativeElement);
 }
 private measure(){
  const limit=parseFloat(getComputedStyle(this.frame.nativeElement).lineHeight)*3;
  const clipped=this.copy.nativeElement.getBoundingClientRect().height>limit+1;
  if(clipped!==this.clipped){
   this.clipped=clipped;
   if(!clipped)this.expanded=false;
   this.cd.markForCheck();
  }
 }
 toggle(){
  this.expanded=!this.expanded;
  if(!this.expanded)this.frame.nativeElement.scrollIntoView({block:'center'});
 }
 ngOnDestroy(){this.observer?.disconnect();}
}
