function collectionSlider() {
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
	const mobile = window.matchMedia('(max-width: 1199px)');
	const pageSlideDurationMs = 380;
	const dragSettleDurationMs = 230;
	const prefix = 'product-collection-slider__';

	function make(tag, name) {
		const node = document.createElement(tag);
		node.className = prefix + name;
		return node;
	}

	for (const section of document.querySelectorAll('.product-collection')) {
		const slider = section.querySelector('.product-collection-part-content__slider');
		if (!slider || $(slider).data('collectionSlider')) continue;
		const hero = section.querySelector('.product-collection-part .product-collection-part-content > img');
		if (!hero || !hero.getAttribute('src')) continue;
		const items = Array.from(slider.querySelectorAll('.' + prefix + 'item'));
		const photos = [hero, ...items.flatMap(item => Array.from(item.querySelectorAll('img[src]')))]
			.filter(image => image.getAttribute('src'))
			.map((image, index) => ({
				src: image.dataset.fullSrc || image.getAttribute('src'),
				srcset: image.dataset.fullSrc ? '' : image.getAttribute('srcset'),
				sizes: image.getAttribute('sizes'),
				alt: image.alt || 'Фото ' + (index + 1),
				thumb: index ? image : image.cloneNode(false)
			}));
		const photosPerPage = Math.max(1, parseInt(slider.dataset.visible, 10) || 3);
		const pageCount = Math.ceil(photos.length / photosPerPage);
		const pageOf = index => Math.floor(index / photosPerPage);
		const wrap = (index, count) => (index + count) % count;
		const pages = [];
		const buttons = [];
		const broken = new Set();
		const transitions = [];
		const frame = make('span', 'frame');
		const track = make('span', 'track');
		const dots = make('div', 'dots');
		const prev = slider.querySelector('.' + prefix + 'nav--prev');
		const next = slider.querySelector('.' + prefix + 'nav--next');
		let viewport = slider.querySelector('.' + prefix + 'viewport');
		if (!viewport) {
			viewport = make('span', 'viewport');
			slider.insertBefore(viewport, next);
		}
		let current = hero;
		let pending = null;
		let prepared = null;
		let selected = 0;
		let readyIndex = 0;
		let displayedPage = 0;
		let movingForward = true;
		let pageAnimation = null;
		let keyboardTarget = null;
		let gesture = null;
		let ignoreClick = false;

		function decodeImage(image) {
			if (image.decode) return image.decode();
			if (image.complete) return image.naturalWidth ? Promise.resolve() : Promise.reject(new Error('Image unavailable'));
			return new Promise(function (resolve, reject) {
				function onResult(event) {
					image.removeEventListener('load', onResult);
					image.removeEventListener('error', onResult);
					if (event.type === 'load') resolve();
					else reject(new Error('Image unavailable'));
				}
				image.addEventListener('load', onResult);
				image.addEventListener('error', onResult);
			});
		}

		function motionDuration(styles, propertyName) {
			const time = styles.getPropertyValue(propertyName).trim();
			return (parseFloat(time) || 0) * (time.endsWith('ms') ? 1 : 1000);
		}

		// Keep the already painted layer as the base for the next transition.
		function commit(entry) {
			const position = transitions.indexOf(entry);
			if (position < 0) return;
			for (const previous of transitions.splice(0, position + 1)) {
				if (previous !== entry) previous.layer.remove();
				previous.animations.forEach(animation => animation.cancel());
			}
			entry.layer.classList.remove('is-revealing');
			entry.layer.removeAttribute('aria-hidden');
			current.remove();
			current = entry.layer;
		}

		function reveal(entry, forward) {
			const { layer, photo, animations } = entry;
			transitions.push(entry);
			layer.style.visibility = 'visible';
			if (reducedMotion.matches || !layer.animate) {
				commit(entry);
				return;
			}
			try {
				const styles = getComputedStyle(frame);
				const duration = motionDuration(styles, '--collection-reveal-duration');
				const useMask = window.CSS && CSS.supports('mask-image', 'linear-gradient(black, transparent)');
				const keyframes = useMask
					? [{ maskPosition: '94.2% 94.2%' }, { maskPosition: '5.8% 5.8%' }]
					: [{ opacity: 0 }, { opacity: 1 }];
				if (useMask) layer.classList.add('is-revealing');
				animations.push(layer.animate(keyframes, { duration: duration, easing: 'ease-out', fill: 'both' }));

				const shift = slider.dataset.photoShift;
				if (shift === 'left' || shift === 'right') {
					const start = parseFloat(styles.getPropertyValue('--collection-shift-offset'));
					const direction = (shift === 'left' ? 1 : -1) * (forward ? 1 : -1);
					animations.push(photo.animate([
						{ transform: 'translateX(' + start * direction + '%)', opacity: 0 },
						{ transform: 'translateX(0)', opacity: 1 }
					], { duration: motionDuration(styles, '--collection-shift-duration'), easing: 'ease-out', fill: 'both' }));
				}
				Promise.all(animations.map(animation => animation.finished))
					.then(() => commit(entry), () => commit(entry));
			} catch {
				commit(entry);
			}
		}

		function markSelection(index) {
			buttons[selected].setAttribute('aria-pressed', 'false');
			dots.children[pageOf(selected)].removeAttribute('aria-current');
			dots.children[pageOf(selected)].classList.remove('is-active');
			selected = index;
			buttons[index].setAttribute('aria-pressed', 'true');
			dots.children[pageOf(index)].setAttribute('aria-current', 'true');
			dots.children[pageOf(index)].classList.add('is-active');
		}

		function focusSelection() {
			if (keyboardTarget === null || buttons[keyboardTarget].parentElement?.inert) return;
			buttons[keyboardTarget].focus({ preventScroll: true });
			keyboardTarget = null;
		}

		function createPhoto(index) {
			const slide = photos[index];
			const photo = document.createElement('img');
			photo.alt = slide.alt;
			photo.draggable = false;
			if (slide.sizes) photo.sizes = slide.sizes;
			if (slide.srcset) photo.srcset = slide.srcset;
			photo.src = slide.src;
			return photo;
		}

		function preparePhoto(index) {
			if (index === selected || prepared?.index === index || broken.has(index) || gesture || pageAnimation) return;
			prepared = { index, photo: createPhoto(index) };
		}

		function cancelPending() {
			if (!pending) return;
			pending.layer.remove();
			pending = null;
			frame.removeAttribute('aria-busy');
		}

		// Only the latest decode can start a transition. A failed URL cannot trap navigation.
		async function selectPhoto(index, forward, focus = false, retry = false) {
			if (gesture) {
				releaseGesture();
				if (!mobile.matches && !pageAnimation) showPage(displayedPage);
			}
			if (pending && index === selected) return;
			cancelPending();
			keyboardTarget = null;
			const step = forward ? 1 : -1;
			for (let tries = 0; tries < photos.length; tries++, index = wrap(index + step, photos.length)) {
				if (index === readyIndex && !broken.has(index)) break;
				if (broken.has(index) && !(retry && tries === 0)) continue;
				// Move the single selection border on click, even while the full image loads.
				movingForward = forward;
				markSelection(index);
				syncPage();
				if (focus) {
					keyboardTarget = index;
					focusSelection();
				}
				const slide = photos[index];
				const photo = prepared?.index === index ? prepared.photo : createPhoto(index);
				prepared = null;
				const layer = make('span', 'layer');
				layer.setAttribute('aria-hidden', 'true');
				layer.style.visibility = 'hidden';
				layer.append(photo);
				const entry = { layer, photo, animations: [] };
				pending = entry;
				frame.setAttribute('aria-busy', 'true');
				try {
					await decodeImage(photo);
					if (!photo.naturalWidth) throw new Error('Empty image');
				} catch {
					if (pending !== entry) return;
					cancelPending();
					broken.add(index);
					buttons[index].setAttribute('aria-label', slide.alt + ' — повторить загрузку');
					continue;
				}
				if (pending !== entry) return;
				pending = null;
				frame.removeAttribute('aria-busy');
				broken.delete(index);
				buttons[index].setAttribute('aria-label', slide.alt);
				readyIndex = index;
				if (transitions.length === 2) commit(transitions[0]);
				frame.append(layer);
				reveal(entry, forward);
				return;
			}
			movingForward = forward;
			if (selected !== readyIndex) markSelection(readyIndex);
			syncPage();
			if (focus) {
				keyboardTarget = readyIndex;
				focusSelection();
			}
		}

		function stepPhoto(forward, focus) {
			selectPhoto(wrap(selected + (forward ? 1 : -1), photos.length), forward, focus);
		}

		// All pages stay mounted. Only visible pages accept pointer input.
		function arrange(first, second) {
			pages.forEach((page, index) => {
				page.style.order = index === first ? '-2' : index === second ? '-1' : '';
				page.inert = index !== first && index !== second;
				for (const button of page.children) {
					button.tabIndex = index === displayedPage ? 0 : -1;
				}
			});
		}

		function showPage(index) {
			displayedPage = index;
			arrange(index);
			focusSelection();
			track.style.transform = '';
		}

		function placeNeighbour(index, forward) {
			if (forward) arrange(displayedPage, index);
			else arrange(index, displayedPage);
		}

		function pageStep() {
			return viewport.getBoundingClientRect().width + (parseFloat(getComputedStyle(track).columnGap) || 0);
		}

		const translate = distance => 'translateX(' + distance + 'px)';
		function finishPage(index, from, to, milliseconds) {
			if (reducedMotion.matches || !track.animate || from === to) {
				showPage(index);
				return;
			}
			track.style.transform = translate(from);
			const animation = track.animate([{ transform: translate(from) }, { transform: translate(to) }],
				{ duration: milliseconds, easing: 'ease-in-out', fill: 'both' });
			pageAnimation = animation;
			function finish() {
				if (pageAnimation !== animation) return;
				pageAnimation = null;
				showPage(index);
				animation.cancel();
				syncPage();
			}
			animation.onfinish = finish;
			animation.oncancel = finish;
		}

		function revealThumbnail() {
			if (!mobile.matches || viewport.scrollWidth <= viewport.clientWidth) return;
			const bounds = viewport.getBoundingClientRect();
			const item = buttons[selected].getBoundingClientRect();
			if (item.left < bounds.left) viewport.scrollLeft += item.left - bounds.left;
			else if (item.right > bounds.right) viewport.scrollLeft += item.right - bounds.right;
		}

		function updateLayout() {
			if (gesture) releaseGesture();
			const animation = pageAnimation;
			pageAnimation = null;
			animation?.cancel();
			track.style.transform = '';
			viewport.scrollLeft = 0;
			if (!mobile.matches) {
				showPage(pageOf(selected));
				return;
			}
			// Mobile uses native scrolling, with every thumbnail in source order.
			for (const page of pages) {
				page.style.order = '';
				page.inert = false;
			}
			for (const button of buttons) button.tabIndex = 0;
			revealThumbnail();
			focusSelection();
		}

		function syncPage() {
			if (mobile.matches) {
				revealThumbnail();
				return;
			}
			const target = pageOf(selected);
			if (pageAnimation || gesture || displayedPage === target) return;
			const step = pageStep();
			placeNeighbour(target, movingForward);
			finishPage(target, movingForward ? 0 : -step, movingForward ? -step : 0, pageSlideDurationMs);
		}

		function releaseGesture() {
			const finished = gesture;
			gesture = null;
			viewport.classList.remove('is-dragging');
			if (finished.target.hasPointerCapture(finished.id)) finished.target.releasePointerCapture(finished.id);
			if (finished.paused && pageAnimation) pageAnimation.play();
			return finished;
		}

		function bindSwipe(target, onPhoto) {
			target.addEventListener('pointerdown', event => {
				if (!event.isPrimary && onPhoto && gesture?.target === target) releaseGesture();
				if (!event.isPrimary || event.button !== 0 || gesture) return;
				ignoreClick = false;
				const strip = !onPhoto && mobile.matches;
				if (strip) {
					if (event.pointerType !== 'mouse' || viewport.scrollWidth <= viewport.clientWidth) return;
				} else if (onPhoto ? photos.length === 1 : pageCount === 1) return;
				const paused = !onPhoto && !!pageAnimation;
				if (paused) pageAnimation.pause();
				gesture = {
					target, paused, strip, startScroll: strip ? viewport.scrollLeft : 0,
					id: event.pointerId, x: event.clientX, y: event.clientY, offset: 0, started: event.timeStamp
				};
			});
			target.addEventListener('pointermove', event => {
				if (gesture?.target !== target || gesture.id !== event.pointerId || gesture.paused) return;
				const dx = event.clientX - gesture.x;
				if (!gesture.distance) {
					const dy = Math.abs(event.clientY - gesture.y);
					if (Math.max(Math.abs(dx), dy) < 6) return;
					if (dy > Math.abs(dx)) {
						releaseGesture();
						if (!mobile.matches) syncPage();
						return;
					}
					gesture.distance = onPhoto ? frame.getBoundingClientRect().width : pageStep();
					ignoreClick = true;
					target.setPointerCapture(event.pointerId);
					if (!onPhoto) viewport.classList.add('is-dragging');
				}
				if (gesture.strip) {
					viewport.scrollLeft = gesture.startScroll - dx;
					return;
				}
				const distance = gesture.distance;
				gesture.offset = Math.max(-distance, Math.min(dx, distance));
				if (onPhoto) return;
				const forward = dx < 0;
				if (gesture.forward !== forward) {
					gesture.forward = forward;
					placeNeighbour(wrap(displayedPage + (forward ? 1 : -1), pageCount), forward);
				}
				track.style.transform = translate(gesture.offset - (forward ? 0 : distance));
			});

			function settle(event) {
				if (gesture?.target !== target || gesture.id !== event.pointerId) return;
				const { distance, offset, strip, x, y, started } = releaseGesture();
				if (strip) return;
				// Resolve taps and swipes together so a swipe cannot also trigger a tap.
				if (onPhoto && mobile.matches && !distance) {
					if (event.type !== 'pointerup' || event.timeStamp - started > 500) return;
					if (Math.max(Math.abs(event.clientX - x), Math.abs(event.clientY - y)) >= 6) return;
					const bounds = frame.getBoundingClientRect();
					stepPhoto(x >= bounds.left + bounds.width / 2);
					return;
				}
				const forward = offset < 0;
				const change = distance && event.type === 'pointerup' && Math.abs(offset) >= Math.min(48, distance * .15);
				if (distance && !onPhoto) {
					const page = change ? wrap(displayedPage + (forward ? 1 : -1), pageCount) : displayedPage;
					const start = forward ? 0 : -distance;
					finishPage(page, start + offset, change ? (forward ? -distance : 0) : start, dragSettleDurationMs);
					if (change) selectPhoto(page * photosPerPage, forward);
				} else if (change) stepPhoto(forward);
				if (!mobile.matches) syncPage();
			}
			target.addEventListener('pointerup', settle);
			target.addEventListener('pointercancel', settle);
			target.addEventListener('lostpointercapture', event => { if (event.target === target) settle(event); });
			target.addEventListener('pointerleave', event => { if (!gesture?.distance) settle(event); });
			target.addEventListener('dragstart', event => event.preventDefault());
		}

		hero.before(frame);
		frame.append(hero);
		photos.forEach(({ thumb, src, alt }, index) => {
			const pageIndex = pageOf(index);
			if (!pages[pageIndex]) {
				const page = make('span', 'page');
				pages.push(page);
				track.append(page);
				const dot = make('button', 'dot');
				dot.type = 'button';
				dot.setAttribute('aria-label', 'Группа ' + (pageIndex + 1) + ' из ' + pageCount);
				dot.addEventListener('click', () => {
					if (pageIndex !== pageOf(selected)) selectPhoto(pageIndex * photosPerPage, pageIndex > pageOf(selected));
				});
				dots.append(dot);
			}
			const button = make('button', 'item');
			button.type = 'button';
			button.dataset.slide = index;
			button.setAttribute('aria-label', alt);
			button.setAttribute('aria-pressed', 'false');
			thumb.removeAttribute('id');
			thumb.alt = '';
			thumb.draggable = false;
			thumb.loading = 'eager';
			function thumbError() {
				if (thumb.getAttribute('src') !== src || thumb.getAttribute('srcset')) {
					thumb.removeAttribute('srcset');
					thumb.src = src;
				} else {
					thumb.hidden = true;
					button.dataset.missing = String(index + 1);
				}
			}
			thumb.addEventListener('error', thumbError);
			thumb.addEventListener('load', () => {
				thumb.hidden = false;
				delete button.dataset.missing;
			});
			if (thumb.dataset.thumbSrc) {
				thumb.removeAttribute('srcset');
				thumb.removeAttribute('sizes');
				thumb.src = thumb.dataset.thumbSrc;
			}
			button.append(thumb);
			if (thumb.complete && !thumb.naturalWidth) thumbError();
			button.addEventListener('pointerenter', event => {
				if (event.pointerType === 'mouse') preparePhoto(index);
			});
			button.addEventListener('focus', () => preparePhoto(index));
			button.addEventListener('click', event => {
				if (ignoreClick && event.detail) return;
				selectPhoto(index, index >= selected, false, true);
			});
			buttons.push(button);
			pages[pageIndex].append(button);
		});

		items.forEach(item => item.remove());
		viewport.replaceChildren(track);
		viewport.classList.toggle('is-draggable', pageCount > 1);
		slider.append(dots);
		slider.style.setProperty('--collection-visible', Math.min(photosPerPage, photos.length));
		section.classList.add('is-slider-ready');
		if (prev) {
			prev.hidden = photos.length === 1;
			prev.addEventListener('click', () => stepPhoto(false));
		}
		if (next) {
			next.hidden = photos.length === 1;
			next.addEventListener('click', () => stepPhoto(true));
		}
		dots.hidden = pageCount === 1;
		slider.addEventListener('keydown', event => {
			if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
			const focus = buttons.includes(event.target);
			switch (event.key) {
				case 'ArrowRight': stepPhoto(true, focus); break;
				case 'ArrowLeft': stepPhoto(false, focus); break;
				case 'Home': selectPhoto(0, true, focus); break;
				case 'End': selectPhoto(photos.length - 1, false, focus); break;
				default: return;
			}
			event.preventDefault();
		});
		bindSwipe(viewport, false);
		bindSwipe(frame, true);
		updateLayout();
		mobile.addEventListener('change', updateLayout);
		if (window.ResizeObserver) new ResizeObserver(revealThumbnail).observe(viewport);
		markSelection(0);
		$(slider).data('collectionSlider', true);

		function firstPhotoFailed() {
			if (current !== hero || readyIndex !== 0) return;
			broken.add(0);
			if (!pending && photos.length > 1) selectPhoto(1, true);
		}
		hero.addEventListener('error', firstPhotoFailed, { once: true });
		if (hero.complete && !hero.naturalWidth) firstPhotoFailed();
	}
}

$(collectionSlider);
