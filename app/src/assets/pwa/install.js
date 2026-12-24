(() => {
  const manifests = new Map([
    ['godirect.fr', 'owner'], ['owner.godirect.fr', 'owner-portal'],
    ['admin.godirect.fr', 'admin'], ['concierge.godirect.fr', 'concierge']
  ]);
  const host=location.hostname.toLowerCase();
  const prefix=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.godirect\.fr$/.test(host) && !['www.godirect.fr','client.godirect.fr'].includes(host);
  const manifest=manifests.get(host)||(host==='www.godirect.fr'?'owner':prefix?'site':null);
  if(!manifest){
    if(location.pathname==='/assets/pwa/install.html')location.replace('https://godirect.fr/assets/pwa/install.html');
    return;
  }
  if(window.gdInstall11j)return;
  const link=document.createElement('link');link.rel='manifest';link.href='/assets/pwa/'+manifest+'.webmanifest';document.head.append(link);
  const theme=document.createElement('meta'); theme.name='theme-color'; theme.content='#173d37';document.head.append(theme);
  if (isSecureContext && 'serviceWorker' in navigator)
    navigator.serviceWorker.register('/godirect-sw.js',{scope:'/'}).catch(e=>console.warn('GoDirect PWA',e));
  const installTrigger = '[data-gd-install] > summary, #install';
  let installPrompt;
  let installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  window.gdInstall11j={
    get ready(){return !!installPrompt&&!installed;},
    get installed(){return installed;},
    async start(){
      if(!installPrompt||installed)return;
      const event=installPrompt;
      installPrompt=undefined;
      refreshInstallState();
      await event.prompt();
      return (await event.userChoice)?.outcome;
    }
  };
  const refreshInstallState = () => {
    dispatchEvent(new Event('gd-install-state'));
    document.documentElement.classList.toggle('gd-pwa-installed', installed);
    const button = document.querySelector('#install');
    if (button) button.hidden = installed || !installPrompt;
    const status = document.querySelector('#status');
    if (installed && status && location.pathname === '/assets/pwa/install.html') status.textContent = 'GoDirect est installé.';
  };
  addEventListener('beforeinstallprompt', event => {
    if (installed) return;
    event.preventDefault();
    installPrompt = event;
    refreshInstallState();
  });
  document.addEventListener('click', async event => {
    const trigger = event.target instanceof Element && event.target.closest(installTrigger);
    if (!trigger || !installPrompt || installed) return;
    event.preventDefault();
    const prompt = installPrompt;
    installPrompt = undefined;
    refreshInstallState();
    try {
      await prompt.prompt();
    } catch {
      const details = trigger.closest('[data-gd-install]');
      if (details) details.open = true;
    }
  });
  addEventListener('appinstalled', () => {
    installed = true;
    installPrompt = undefined;
    refreshInstallState();
  });
  refreshInstallState();
  addEventListener('DOMContentLoaded', refreshInstallState);
})();
