import {Injectable, signal} from '@angular/core';
import {HttpHandler, HttpInterceptor, HttpRequest} from '@angular/common/http';
import {defer, finalize} from 'rxjs';

@Injectable({providedIn:'root'})
export class GdLoading implements HttpInterceptor {
  readonly visible=signal(false);
  private running=0;
  private timer?:ReturnType<typeof setTimeout>;

  intercept(req:HttpRequest<unknown>,next:HttpHandler){
    // The revenue card has its own progress, cancellation and retry.
    if(/^\/api\/owners\/[^/]+\/booking-revenue(?:[?]|$)/.test(req.url))return next.handle(req);
    // Avoid showing progress for background chat, notifications and media.
    if(req.method!=='GET'||!/^\/api\/(?:me\/(?:bookings|feedbacks|profile)|admin\/bookings|manage|owners?|concierge\/assets|platform\/admin|assets|public)(?:[/?]|$)/.test(req.url))
      return next.handle(req);
    return defer(()=>{
      if(++this.running===1)this.timer=setTimeout(()=>this.visible.set(true),180);
      return defer(()=>next.handle(req)).pipe(finalize(()=>{
        if(--this.running===0){
          clearTimeout(this.timer);
          this.visible.set(false);
        }
      }));
    });
  }
}
