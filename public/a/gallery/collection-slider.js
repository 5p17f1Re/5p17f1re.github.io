function collectionSlider() {
	var pageSlideDurationMs = 380;
	var dragSettleDurationMs = 230;
	var dragStartDistancePx = 6;
	var pageSwipeDistancePx = 48;
	var pageSwipeFraction = 0.15;
	var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

	$('.product-collection').each(function () {
		var $section = $(this);
		var $slider = $section.find('.product-collection-part-content__slider').first();
		if (!$slider.length || $slider.data('collectionSlider')) return;

		// Первое фото уже есть слева. В исходной ленте лежат фото со второго до последнего.
		var $hero = $section.find('.product-collection-part').first()
			.find('.product-collection-part-content > img').first();
		if (!$hero.attr('src')) return;
		var thumbnailImages = [$hero[0].cloneNode(false)];
		var $sourceItems = $slider.find('.product-collection-slider__item');
		$sourceItems.find('img').each(function () {
			if (this.getAttribute('src')) thumbnailImages.push(this);
		});

		var photos = thumbnailImages.map(function (image) { return image.cloneNode(false); });
		var photosPerPage = Math.max(1, parseInt($slider.attr('data-visible'), 10) || 3);
		var pageCount = Math.ceil(photos.length / photosPerPage);
		var pages = [];
		var preparingPages = new Set();
		var readyPages = new Set();
		var selectedPhoto = 0;
		var displayedPage = 0;
		var movingForward = true;
		var pageAnimation = null;
		var gesture = null;
		var ignorePointerClick = false;

		var nextPhotoRequest = 0;
		var displayedPhotoRequest = 0;
		var displayedPhotoIndex = 0;
		var photoLayers = new Map();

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
			var time = styles.getPropertyValue(propertyName).trim();
			return (parseFloat(time) || 0) * (time.endsWith('ms') ? 1 : 1000);
		}

		async function revealPhoto(photoIndex, forward) {
			var slide = photos[photoIndex];
			var frame = $hero[0].parentNode;
			var request = ++nextPhotoRequest;
			var photo = slide.cloneNode(false);
			photo.removeAttribute('id');
			photo.loading = 'eager';

			// Порядок слоёв задаёт клик. Фото может декодироваться позже следующего.
			var layer = document.createElement('span');
			layer.className = 'product-collection-slider__layer';
			layer.setAttribute('aria-hidden', 'true');
			layer.style.visibility = 'hidden';
			layer.appendChild(photo);
			frame.appendChild(layer);
			photoLayers.set(request, layer);

			function retireOlderLayers() {
				displayedPhotoRequest = request;
				photoLayers.forEach(function (olderLayer, order) {
					if (order < request) olderLayer.style.visibility = 'hidden';
				});
			}

			async function commitPhoto() {
				if (request <= displayedPhotoRequest) return;
				retireOlderLayers();
				displayedPhotoIndex = photoIndex;
				// Слой закрывает кадр, пока браузер готовит src постоянного img.
				layer.classList.remove('is-revealing');
				layer.style.visibility = 'visible';
				['sizes', 'srcset', 'src', 'alt'].forEach(function (attribute) {
					if (slide.hasAttribute(attribute)) $hero.attr(attribute, slide.getAttribute(attribute));
					else $hero.removeAttr(attribute);
				});
				try {
					await decodeImage($hero[0]);
				} catch {
					if (request === displayedPhotoRequest) {
						$hero[0].replaceWith(photo);
						$hero = $(photo);
					}
				}
			}

			var animations = [];
			try {
				await decodeImage(photo);
				if (!photo.naturalWidth) throw new Error('Image unavailable');
				if (request < displayedPhotoRequest) return;
				if (!layer.animate || reducedMotion.matches) {
					await commitPhoto();
					return;
				}
				var styles = getComputedStyle(frame);
				var duration = motionDuration(styles, '--collection-reveal-duration');
				var useMask = window.CSS && CSS.supports('mask-image', 'linear-gradient(black, transparent)');
				var keyframes = useMask
					? [{ maskPosition: '94.2% 94.2%' }, { maskPosition: '5.8% 5.8%' }]
					: [{ opacity: 0 }, { opacity: 1 }];
				if (useMask) layer.classList.add('is-revealing');
				animations.push(layer.animate(keyframes, { duration: duration, easing: 'ease-out', fill: 'both' }));

				var shift = $slider.attr('data-photo-shift');
				if (shift === 'left' || shift === 'right') {
					var start = parseFloat(styles.getPropertyValue('--collection-shift-offset'));
					var direction = (shift === 'left' ? 1 : -1) * (forward ? 1 : -1);
					animations.push(photo.animate([
						{ transform: 'translateX(' + start * direction + '%)', opacity: 0 },
						{ transform: 'translateX(0)', opacity: 1 }
					], { duration: motionDuration(styles, '--collection-shift-duration'), easing: 'ease-out', fill: 'both' }));
				}
				layer.style.visibility = 'visible';
				await Promise.all(animations.map(function (animation) { return animation.finished; }));
				await commitPhoto();
			} catch {
				// При ошибке анимации показываем загруженное фото сразу.
				if (photo.naturalWidth) {
					await commitPhoto();
				} else if (request === nextPhotoRequest) {
					// При ошибке загрузки возвращаем рамку и точку к видимому фото.
					retireOlderLayers();
					movingForward = displayedPhotoIndex >= selectedPhoto;
					selectedPhoto = displayedPhotoIndex;
					updateSelection();
					syncPage();
				}
			} finally {
				animations.forEach(function (animation) { animation.cancel(); });
				layer.remove();
				photoLayers.delete(request);
			}
		}

		var $viewport = $slider.find('.product-collection-slider__viewport').first();
		if (!$viewport.length) {
			$viewport = $('<span class="product-collection-slider__viewport"></span>');
			$slider.find('.product-collection-slider__nav--prev').after($viewport);
		}
		var $track = $('<span class="product-collection-slider__track"></span>');
		var $dots = $('<div class="product-collection-slider__dots"></div>');
		$sourceItems.remove();
		$viewport.empty().append($track).toggleClass('is-draggable', pageCount > 1);
		$slider.append($dots);
		$slider[0].style.setProperty('--collection-visible', Math.min(photosPerPage, photos.length));
		$hero.wrap('<span class="product-collection-slider__frame"></span>');
		$section.addClass('is-slider-ready');

		photos.forEach(function (photo, photoIndex) {
			var pageIndex = Math.floor(photoIndex / photosPerPage);
			if (!pages[pageIndex]) {
				pages.push(document.createElement('span'));
				pages[pageIndex].className = 'product-collection-slider__page';
				$('<button type="button" class="product-collection-slider__dot"></button>')
					.attr('aria-label', 'Группа ' + (pageIndex + 1) + ' из ' + pageCount)
					.appendTo($dots);
			}
			var $thumbnail = $('<button type="button" class="product-collection-slider__item"></button>')
				.attr('data-slide', photoIndex)
				.attr('aria-label', photo.alt || 'Фото ' + (photoIndex + 1));
			$thumbnail.append($(thumbnailImages[photoIndex]).removeAttr('id').attr({ alt: '', draggable: 'false', loading: 'eager' }));
			pages[pageIndex].appendChild($thumbnail[0]);
		});

		var $thumbnails = $(pages).children();
		var $nav = $slider.find('.product-collection-slider__nav');
		$nav.prop('hidden', photos.length === 1);
		$dots.prop('hidden', pageCount === 1);

		function updateSelection() {
			$thumbnails.attr('aria-pressed', 'false').eq(selectedPhoto).attr('aria-pressed', 'true');
			var selectedPage = Math.floor(selectedPhoto / photosPerPage);
			$dots.children().each(function (pageIndex) {
				var active = pageIndex === selectedPage;
				$(this).toggleClass('is-active', active).attr('aria-current', active ? 'true' : null);
			});
		}

		function preparePage(pageIndex) {
			if (readyPages.has(pageIndex) || preparingPages.has(pageIndex)) return;
			preparingPages.add(pageIndex);
			var images = pages[pageIndex].querySelectorAll('img');
			Promise.allSettled(Array.from(images, decodeImage)).then(function () {
				preparingPages.delete(pageIndex);
				readyPages.add(pageIndex);
				// За время загрузки пользователь мог сменить фото или направление жеста.
				if (gesture && gesture.distance) renderDrag();
				syncPage();
			});
		}

		function pageStep() {
			var gap = parseFloat(getComputedStyle($track[0]).columnGap) || 0;
			return $viewport[0].getBoundingClientRect().width + gap;
		}

		function translate(distance) {
			return 'translateX(' + distance + 'px)';
		}

		// На стыке последней и первой групп сохраняем направление проезда.
		function placeNeighbour(pageIndex, forward) {
			var neighbour = pages[pageIndex];
			var displayed = pages[displayedPage];
			var track = $track[0];
			Array.from(track.children).forEach(function (page) {
				if (page !== displayed && page !== neighbour) page.remove();
			});
			if (forward) track.appendChild(neighbour);
			else track.insertBefore(neighbour, displayed);
			neighbour.inert = true;
		}

		function showPage(pageIndex) {
			displayedPage = pageIndex;
			var page = pages[pageIndex];
			page.inert = false;
			// Сохраняем узел с уже показанными изображениями на месте.
			Array.from($track[0].children).forEach(function (other) {
				if (other !== page) other.remove();
			});
			if (!page.parentNode) $track[0].appendChild(page);
			$track[0].style.transform = '';
			preparePage(pageIndex);
			if (pageCount > 1) {
				preparePage(adjacentPage(true));
				preparePage(adjacentPage(false));
			}
		}

		function finishPage(pageIndex, from, to, duration) {
			if (reducedMotion.matches || !$track[0].animate || from === to) {
				showPage(pageIndex);
				return;
			}
			var animation = $track[0].animate([
				{ transform: translate(from) },
				{ transform: translate(to) }
			], { duration: duration, easing: 'ease-in-out', fill: 'both' });
			pageAnimation = animation;
			animation.onfinish = function () {
				pageAnimation = null;
				showPage(pageIndex);
				animation.cancel();
				syncPage();
			};
		}

		function syncPage() {
			var selectedPage = Math.floor(selectedPhoto / photosPerPage);
			if (pageAnimation || gesture || displayedPage === selectedPage) return;
			if (!readyPages.has(selectedPage)) {
				preparePage(selectedPage);
				return;
			}
			var distance = pageStep();
			placeNeighbour(selectedPage, movingForward);
			finishPage(selectedPage, movingForward ? 0 : -distance, movingForward ? -distance : 0, pageSlideDurationMs);
		}

		function selectPhoto(photoIndex, forward) {
			if (gesture) {
				releaseGesture();
				showPage(displayedPage);
			}
			if (photoIndex !== selectedPhoto) {
				movingForward = forward;
				selectedPhoto = photoIndex;
				updateSelection();
				revealPhoto(photoIndex, forward);
			}
			syncPage();
		}

		function stepPhoto(forward) {
			var next = (selectedPhoto + (forward ? 1 : -1) + photos.length) % photos.length;
			selectPhoto(next, forward);
		}

		function adjacentPage(forward) {
			return (displayedPage + (forward ? 1 : -1) + pageCount) % pageCount;
		}

		$slider.on('click', '.product-collection-slider__nav--next', function () { stepPhoto(true); });
		$slider.on('click', '.product-collection-slider__nav--prev', function () { stepPhoto(false); });
		$track.on('click', '.product-collection-slider__item', function (event) {
			if (ignorePointerClick && event.detail !== 0) return;
			var photoIndex = Number(this.getAttribute('data-slide'));
			selectPhoto(photoIndex, photoIndex >= selectedPhoto);
		});
		$dots.on('click', '.product-collection-slider__dot', function () {
			var pageIndex = $(this).index();
			if (pageIndex !== Math.floor(selectedPhoto / photosPerPage)) {
				selectPhoto(pageIndex * photosPerPage, pageIndex > Math.floor(selectedPhoto / photosPerPage));
			}
		});

		function releaseGesture() {
			var finished = gesture;
			gesture = null;
			$viewport.removeClass('is-dragging');
			if ($viewport[0].hasPointerCapture(finished.id)) $viewport[0].releasePointerCapture(finished.id);
			return finished;
		}

		$viewport.on('pointerdown', function (event) {
			var pointer = event.originalEvent;
			if (!pointer.isPrimary || pointer.button !== 0) return;
			ignorePointerClick = false;
			if (pageAnimation || pageCount === 1) return;
			gesture = { id: pointer.pointerId, x: pointer.clientX, y: pointer.clientY, offset: 0 };
		});
		$viewport.on('pointermove', function (event) {
			var pointer = event.originalEvent;
			if (!gesture || gesture.id !== pointer.pointerId) return;
			var offset = pointer.clientX - gesture.x;
			if (!gesture.distance) {
				var vertical = Math.abs(pointer.clientY - gesture.y);
				if (Math.max(Math.abs(offset), vertical) < dragStartDistancePx) return;
				if (vertical > Math.abs(offset)) {
					releaseGesture();
					return;
				}
				gesture.distance = pageStep();
				ignorePointerClick = true;
				this.setPointerCapture(pointer.pointerId);
				$viewport.addClass('is-dragging');
			}
			gesture.offset = Math.max(-gesture.distance, Math.min(offset, gesture.distance));
			renderDrag();
		});

		function renderDrag() {
			var forward = gesture.offset < 0;
			var neighbour = adjacentPage(forward);
			if (!readyPages.has(neighbour)) {
				if (gesture.forward !== undefined) {
					showPage(displayedPage);
					gesture.forward = undefined;
				}
				preparePage(neighbour);
				return;
			}
			if (gesture.forward !== forward) {
				gesture.forward = forward;
				placeNeighbour(neighbour, forward);
			}
			$track[0].style.transform = translate(gesture.offset - (forward ? 0 : gesture.distance));
		}

		function settleGesture(event, cancelled) {
			if (!gesture || gesture.id !== event.originalEvent.pointerId) return;
			var finished = releaseGesture();
			if (!finished.distance) return;
			var distance = finished.distance;
			var forward = finished.offset < 0;
			var threshold = Math.min(pageSwipeDistancePx, distance * pageSwipeFraction);
			var changePage = !cancelled && Math.abs(finished.offset) >= threshold;
			var targetPage = changePage ? adjacentPage(forward) : displayedPage;
			var start = forward ? 0 : -distance;
			var end = changePage ? (forward ? -distance : 0) : start;
			if (finished.forward !== undefined) {
				finishPage(targetPage, start + finished.offset, end, dragSettleDurationMs);
			}
			if (changePage) selectPhoto(targetPage * photosPerPage, forward);
		}
		$viewport.on('pointerup', function (event) { settleGesture(event, false); });
		$viewport.on('pointercancel', function (event) { settleGesture(event, true); });
		$viewport.on('lostpointercapture', function (event) {
			// При касании превью передаёт захват указателя ленте. Его событие всплывает сюда.
			if (event.target === this) settleGesture(event, true);
		});
		$viewport.on('pointerleave', function (event) {
			if (gesture && !gesture.distance && gesture.id === event.originalEvent.pointerId) releaseGesture();
		});
		$viewport.on('dragstart', function (event) { event.preventDefault(); });

		showPage(0);
		updateSelection();
		$slider.data('collectionSlider', true);
	});
}

$(collectionSlider);
