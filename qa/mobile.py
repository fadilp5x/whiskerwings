"""Exercise simultaneous hardware-style touches through Chromium DevTools.
Start the Vite dev server first. Install Python Playwright and its Chromium browser.
Use WW_URL for the dev-server URL and CHROMIUM_PATH for a custom Chromium binary.
"""
import json
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as w:
    browser = w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'])
    context = browser.new_context(viewport={'width': 844, 'height': 390}, has_touch=True, is_mobile=True, device_scale_factor=2)
    p = context.new_page()
    p.set_default_timeout(60000)
    cdp = context.new_cdp_session(p)
    cdp.send('Emulation.setTouchEmulationEnabled', {'enabled': True, 'maxTouchPoints': 8})
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.goto(os.getenv('WW_URL', 'http://localhost:5173'), wait_until='domcontentloaded')
    p.get_by_text('Press any key or click to start', exact=False).wait_for(timeout=130000)
    p.keyboard.press('Enter')
    p.wait_for_timeout(1100)
    p.keyboard.press('Space')
    p.get_by_role('button', name='PLAY NOW', exact=False).click()

    def wait(expr):
        p.wait_for_function(expr, timeout=60000)

    def log(name, value):
        print(name, json.dumps(value), flush=True)
    ev = p.evaluate
    wait('window.__island?.mode==="play" && document.querySelector(".island-tools")')
    log('initial graphics', ev('({dpr:__island.renderer.getPixelRatio(), shadow:__island.world.sun.shadow.mapSize.x})'))
    assert ev('__island.renderer.getPixelRatio()<=1.5 && __island.world.sun.shadow.mapSize.x===1024')
    log('hitboxes', ev('Array.from(document.querySelectorAll(".action-arc button"),b=>[b.dataset.pad,b.offsetWidth,b.offsetHeight])'))
    assert p.locator('[data-pad=fire]').count() == 0
    p.locator('[data-pad=vehicle]').tap()
    wait('__island.activity==="road"')
    p.locator('[data-pad=vehicle]').tap()
    wait('__island.activity==="flight"')
    p.get_by_label('Activity', exact=True).select_option('patrol')
    p.locator('[data-pad=fire]').wait_for()

    def pt(n, id):
        b = p.locator('[data-pad=' + n + ']').bounding_box()
        return {'x': b['x'] + b['width'] / 2, 'y': b['y'] + b['height'] / 2, 'id': id}

    def touch(k, ps):
        cdp.send('Input.dispatchTouchEvent', {'type': k, 'touchPoints': ps})
    j = pt('stick', 1)
    boost = pt('boost', 2)
    fire = pt('fire', 3)
    thr = pt('throttle', 4)
    rocket = pt('rocket', 5)
    touch('touchStart', [j])
    j['x'] += 24
    j['y'] -= 15
    touch('touchMove', [j])
    touch('touchStart', [j, boost, fire, thr, rocket])
    wait('__island.input.touch.owners.size===5 && __island.patrol.shots>=4 && __island.patrol.rockets>0')
    log('five-contact', ev('({owners:[...__island.input.touch.owners.values()],x:__island.input.touch.x,y:__island.input.touch.y,boost:__island.input.touch.boost,shots:__island.patrol.shots,rockets:__island.patrol.rockets,roll:__island.sIn.roll,throttle:__island.flight.throttle,heldThrottle:__island.beforeBoost})'))
    touch('touchEnd', [boost])
    wait('!__island.input.touch.boost && __island.input.touch.fire && __island.input.touch.x>.3')
    touch('touchCancel', [])
    wait('__island.input.touch.owners.size===0 && !__island.input.touch.fire')
    p.get_by_label('Touch controls: auto', exact=True).click()
    p.get_by_label('Touch controls: on', exact=True).click()
    wait('!document.querySelector(".flight-pad")')
    p.get_by_label('Touch controls: off', exact=True).click()
    wait('document.querySelector(".flight-pad")')
    p.set_viewport_size({'width': 390, 'height': 844})
    p.locator('.rotate-tip').tap()
    wait('!document.querySelector(".rotate-tip")')
    p.set_viewport_size({'width': 1024, 'height': 768})
    wait('document.querySelector(".flight-pad")')
    log('tablet', ev('({width:innerWidth,fire:document.querySelector(".pad-fire").getBoundingClientRect().width})'))
    assert not errors, errors
    browser.close()
