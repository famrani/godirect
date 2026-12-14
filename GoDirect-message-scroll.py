from pathlib import Path
import argparse
parser=argparse.ArgumentParser()
parser.add_argument('--check', action='store_true')
args=parser.parse_args()
src=Path('app/src')
page=src/'app/messaging/messaging.component.html'
styles=src/'styles.css'
if not page.is_file() or not styles.is_file():
    raise SystemExit('Run from the boatify project root.')
html=page.read_text()
for marker in ('messaging-shell','chat-layout','class="conversation"','class="messages"','[class.contact]'):
    if marker not in html:
        raise SystemExit('Unexpected messaging layout. Missing '+marker)
css="""
/* GoDirect inbox viewport v1. Keep the booking inquiry page in normal flow. */
app-root:has(.messaging-shell:not(.contact)) {
  height: calc(100dvh - var(--gd-mobile-nav-height, 0px));
  min-height: 0;
  display: flex;
  flex-direction: column;
}
app-root:has(.messaging-shell:not(.contact)) > :is(app-shared-header, app-release-footer) { flex: none; }
app-root .gd-panel:has(.messaging-shell:not(.contact)) {
  min-height: 0;
  grid-template-rows: minmax(0, 1fr);
}
app-root .gd-panel:has(.messaging-shell:not(.contact)) .gd-aside {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
app-root .gd-panel:has(.messaging-shell:not(.contact)) .gd-aside nav {
  position: static;
  max-height: none;
}
app-root .gd-main:has(.messaging-shell:not(.contact)),
app-root :has(> app-platform-layout):has(.messaging-shell:not(.contact)),
app-root app-platform-layout:has(.messaging-shell:not(.contact)),
app-root .platform-shell:has(.messaging-shell:not(.contact)),
app-root .platform-content:has(.messaging-shell:not(.contact)),
app-root .messaging-shell:not(.contact) {
  display: flex;
  flex-direction: column;
  flex: 1 1 0%;
  min-height: 0;
  min-width: 0;
}
app-root .messaging-shell:not(.contact) > .chat-layout {
  flex: 1 1 0%;
  min-height: 0;
  height: auto;
}
app-root .messaging-shell:not(.contact) > a { align-self: flex-start; }
app-root .messaging-shell:not(.contact) :is(.messages, .chat-layout > aside, .info) {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior-y: contain;
}
app-root .messaging-shell:not(.contact) .conversation > form {
  flex: none;
  max-height: 38%;
  overflow-y: auto;
}
app-root .messaging-shell:not(.contact) .conversation > .heading {
  flex: none;
}
@media (max-width: 800px) {
  app-root .gd-panel:has(.messaging-shell:not(.contact)) {
    display: flex;
    flex-direction: column;
  }
  app-root .gd-panel:has(.messaging-shell:not(.contact)) .gd-aside {
    flex: none;
    max-height: 22dvh;
  }
}
"""
old=styles.read_bytes()
if css.strip().encode() in old:
    print('Already installed.')
elif b'GoDirect inbox viewport v1' in old:
    raise SystemExit('A different version of this fix is present.')
elif args.check:
    print('Ready to update app/src/styles.css. No files written.')
else:
    with styles.open('ab') as target:
        target.write(b'\n'+css.encode())
    print('Updated app/src/styles.css')
