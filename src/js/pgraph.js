(function initPGraph(root, factory) {
    const api = factory();

    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }

    if (root) {
        root.PGraph = api.PGraph;
        root.createPGraph = api.createPGraph;
        root.evaluatePGraph = api.evaluatePGraph;

        if (root.customElements && !root.customElements.get('p-graph')) {
            root.customElements.define('p-graph', api.PGraphElement);
        }
    }
})(typeof globalThis !== 'undefined' ? globalThis : undefined, function pGraphFactory() {
    const SVG_NS = 'http://www.w3.org/2000/svg';

    /**
     * Curve connection type between two points.
     *
     * - `linear`: straight segment between two points.
     * - `step`: horizontal step followed by a vertical segment.
     * - `bezier` / `smooth`: smoothed curve between two points.
     *
     * @typedef {'linear'|'step'|'bezier'|'smooth'} PGraphCurveType
     */

    /**
     * Configurable curve point.
     *
     * @typedef {Object} PGraphPoint
     * @property {string} [id] Optional point identifier.
     * @property {number} x Position on the X axis.
     * @property {number} y Position on the Y axis.
     * @property {boolean} [fixed=false] Fully locks the point.
     * @property {boolean} [lockX=false] Locks horizontal movement only.
     * @property {boolean} [lockY=false] Locks vertical movement only.
     */

    /**
     * Complete PGraph configuration.
     *
     * @typedef {Object} PGraphConfig
     * @property {number} [minX] Minimum X-axis value. Inferred from points when omitted.
     * @property {number} [maxX] Maximum X-axis value. Inferred from points when omitted.
     * @property {number} [minY] Minimum Y-axis value. Inferred from points when omitted.
     * @property {number} [maxY] Maximum Y-axis value. Inferred from points when omitted.
     * @property {PGraphPoint[]} [points] Curve control points.
     * @property {number|null} [pointCount=null] Minimum point count. Missing points are interpolated.
     * @property {PGraphCurveType} [curve='linear'] Connection type between points.
     * @property {number} [padding=28] Internal SVG drawing padding, in pixels.
     * @property {boolean} [grid=true] Shows or hides the grid.
     * @property {number} [gridResolution=4] Number of background grid subdivisions.
     * @property {string} [labelX=''] Label displayed below the X axis.
     * @property {string} [labelY=''] Label displayed beside the Y axis.
     * @property {boolean} [showMinMax=false] Shows min/max values for both axes.
     * @property {boolean} [axisGraduation=false] Shows axis tick marks and values.
     * @property {number|null} [axisResolution=null] Axis tick spacing in data units.
     * @property {number|null} [snap=null] Value snapping step used while dragging.
     */

    /**
     * State returned by `getState()`.
     *
     * @typedef {Object} PGraphState
     * @property {PGraphConfig} config Current normalized configuration.
     * @property {PGraphPoint[]} points Copy of the current points.
     */

    /**
     * Function called by internal PGraph events.
     *
     * @callback PGraphEventHandler
     * @param {Object} detail Event payload.
     * @returns {void}
     */

    const DEFAULT_CONFIG = {
        minX: 0,
        maxX: 1,
        minY: 0,
        maxY: 1,
        points: [
            { x: 0, y: 0, fixed: true },
            { x: 1, y: 1, fixed: true },
        ],
        pointCount: null,
        curve: 'linear',
        padding: 28,
        grid: true,
        gridResolution: 4,
        labelX: '',
        labelY: '',
        showMinMax: false,
        axisGraduation: false,
        axisResolution: null,
        snap: null,
    };
    const MAX_AXIS_VALUES = 200;

    const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
    const hasOwn = (object, property) => Object.prototype.hasOwnProperty.call(object, property);

    /**
     * Merges user configuration with default values.
     *
     * @private
     * @param {PGraphConfig} [config={}] Partial configuration.
     * @returns {PGraphConfig} Normalized configuration.
     */
    function mergeConfig(config = {}) {
        const merged = { ...DEFAULT_CONFIG, ...config };

        // Missing bounds are inferred so the API stays convenient with a simple point list.
        if (Array.isArray(config.points) && config.points.length > 0) {
            const finitePoints = config.points.filter((point) => Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)));

            if (finitePoints.length > 0) {
                if (!hasOwn(config, 'minX')) {
                    merged.minX = Math.min(...finitePoints.map((point) => Number(point.x)));
                }

                if (!hasOwn(config, 'maxX')) {
                    merged.maxX = Math.max(...finitePoints.map((point) => Number(point.x)));
                }

                if (!hasOwn(config, 'minY')) {
                    merged.minY = Math.min(...finitePoints.map((point) => Number(point.y)));
                }

                if (!hasOwn(config, 'maxY')) {
                    merged.maxY = Math.max(...finitePoints.map((point) => Number(point.y)));
                }
            }
        }

        merged.labelX = typeof merged.labelX === 'string' ? merged.labelX : '';
        merged.labelY = typeof merged.labelY === 'string' ? merged.labelY : '';
        merged.showMinMax = Boolean(merged.showMinMax);
        merged.axisGraduation = Boolean(merged.axisGraduation);
        merged.axisResolution = normalizePositiveNumber(merged.axisResolution, null);
        merged.gridResolution = normalizePositiveInteger(merged.gridResolution, DEFAULT_CONFIG.gridResolution);
        merged.points = normalizePoints(merged.points, merged);

        if (Number.isInteger(merged.pointCount) && merged.pointCount > merged.points.length) {
            merged.points = fillPoints(merged.points, merged.pointCount, merged);
        }

        return merged;
    }

    /**
     * Normalizes an optional positive number.
     *
     * @private
     * @param {*} value Value to normalize.
     * @param {number|null} fallback Fallback used when value is invalid.
     * @returns {number|null} Normalized value.
     */
    function normalizePositiveNumber(value, fallback) {
        const number = Number(value);

        return Number.isFinite(number) && number > 0 ? number : fallback;
    }

    /**
     * Normalizes a positive integer.
     *
     * @private
     * @param {*} value Value to normalize.
     * @param {number} fallback Fallback used when value is invalid.
     * @returns {number} Normalized integer.
     */
    function normalizePositiveInteger(value, fallback) {
        const number = Math.round(Number(value));

        return Number.isFinite(number) && number > 0 ? number : fallback;
    }

    /**
     * Normalizes, clamps, and sorts points by X position.
     *
     * @private
     * @param {PGraphPoint[]} points Points to normalize.
     * @param {PGraphConfig} config Configuration containing axis bounds.
     * @returns {PGraphPoint[]} Normalized points.
     */
    function normalizePoints(points, config) {
        const safePoints = Array.isArray(points) && points.length >= 2 ? points : DEFAULT_CONFIG.points;

        const normalized = safePoints
            .map((point, index) => ({
                id: point.id || `pgraph-point-${index}`,
                x: clamp(Number(point.x), config.minX, config.maxX),
                y: clamp(Number(point.y), config.minY, config.maxY),
                fixed: Boolean(point.fixed),
                lockX: Boolean(point.lockX || point.fixedX),
                lockY: Boolean(point.lockY || point.fixedY),
            }))
            .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
            .sort((a, b) => a.x - b.x);

        return normalized.length >= 2 ? normalized : DEFAULT_CONFIG.points;
    }

    /**
     * Adds intermediate points when `pointCount` is greater than the provided point count.
     *
     * @private
     * @param {PGraphPoint[]} points Existing points.
     * @param {number} pointCount Expected total point count.
     * @param {PGraphConfig} config Current configuration.
     * @returns {PGraphPoint[]} Completed points.
     */
    function fillPoints(points, pointCount, config) {
        const filled = points.slice();
        const first = filled[0];
        const last = filled[filled.length - 1];

        while (filled.length < pointCount) {
            const ratio = filled.length / (pointCount - 1);
            filled.splice(filled.length - 1, 0, {
                id: `pgraph-point-${filled.length}`,
                x: first.x + (last.x - first.x) * ratio,
                y: first.y + (last.y - first.y) * ratio,
                fixed: false,
                lockX: false,
                lockY: false,
            });
        }

        return normalizePoints(filled, config);
    }

    /**
     * Creates an SVG element with attributes.
     *
     * @private
     * @param {string} name SVG element name.
     * @param {Object.<string, string|number|boolean>} [attributes={}] Attributes to apply.
     * @returns {SVGElement} Created SVG element.
     */
    function createSvgElement(name, attributes = {}) {
        const element = document.createElementNS(SVG_NS, name);

        Object.entries(attributes).forEach(([key, value]) => {
            element.setAttribute(key, String(value));
        });

        return element;
    }

    /**
     * Creates an SVG text element.
     *
     * @private
     * @param {string|number} text Text content.
     * @param {Object.<string, string|number|boolean>} attributes Attributes to apply.
     * @returns {SVGElement} Created text element.
     */
    function createSvgText(text, attributes) {
        const element = createSvgElement('text', attributes);
        element.textContent = String(text);

        return element;
    }

    /**
     * Formats axis values for display.
     *
     * @private
     * @param {number} value Numeric value.
     * @returns {string} Display label.
     */
    function formatAxisValue(value) {
        return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
    }

    /**
     * Interpolates the Y value between two points according to the curve type.
     *
     * @private
     * @param {PGraphCurveType} curve Curve type.
     * @param {PGraphPoint} previous Previous point.
     * @param {PGraphPoint} next Next point.
     * @param {number} ratio Progress between 0 and 1.
     * @returns {number} Interpolated Y value.
     */
    function interpolateCurve(curve, previous, next, ratio) {
        if (curve === 'step') {
            return previous.y;
        }

        if (curve === 'bezier' || curve === 'smooth') {
            const eased = ratio * ratio * (3 - 2 * ratio);
            return previous.y + (next.y - previous.y) * eased;
        }

        return previous.y + (next.y - previous.y) * ratio;
    }

    /**
     * Computes a Y value from a PGraph configuration without creating a DOM component.
     *
     * @param {PGraphConfig} config Curve configuration.
     * @param {number} x X value to evaluate.
     * @returns {number} Matching Y value on the curve.
     *
     * @example
     * const y = evaluatePGraph({
     *   points: [{ x: 0, y: 0 }, { x: 10, y: 20 }],
     * }, 5);
     * // y === 10
     */
    function evaluatePGraph(config, x) {
        const normalizedConfig = mergeConfig(config);
        const points = normalizedConfig.points;
        const valueX = clamp(Number(x), normalizedConfig.minX, normalizedConfig.maxX);

        if (valueX <= points[0].x) {
            return points[0].y;
        }

        for (let index = 1; index < points.length; index += 1) {
            const previous = points[index - 1];
            const next = points[index];

            if (valueX <= next.x) {
                const span = next.x - previous.x || 1;
                const ratio = clamp((valueX - previous.x) / span, 0, 1);
                return interpolateCurve(normalizedConfig.curve, previous, next, ratio);
            }
        }

        return points[points.length - 1].y;
    }

    const HTMLElementBase = typeof HTMLElement === 'undefined' ? class { } : HTMLElement;

    /**
     * JavaScript component for displaying and editing a 2D curve.
     *
     * @class
     */
    class PGraph {
        /**
         * Creates a PGraph instance inside an HTML container.
         *
         * @param {HTMLElement} container Element where the graph will be rendered.
         * @param {PGraphConfig} [config={}] Initial configuration.
         * @throws {Error} If no container is provided.
         *
         * @example
         * const graph = new PGraph(document.querySelector('#graph'), {
         *   points: [
         *     { x: 0, y: 0, fixed: true },
         *     { x: 50, y: 80 },
         *     { x: 100, y: 20, fixed: true },
         *   ],
         *   curve: 'smooth',
         * });
         */
        constructor(container, config = {}) {
            if (!container) {
                throw new Error('PGraph requires a container element.');
            }

            this.container = container;
            this.config = mergeConfig(config);
            this.activePointIndex = null;
            this.listeners = new Map();
            this.size = { width: 640, height: 320 };
            this.handlePointerMove = this.handlePointerMove.bind(this);
            this.handlePointerUp = this.handlePointerUp.bind(this);

            this.mount();
            this.render();
        }

        /**
         * Mounts the internal DOM structure into the container.
         *
         * @private
         * @returns {void}
         */
        mount() {
            this.root = document.createElement('div');
            this.root.className = 'pgraph';
            this.svg = createSvgElement('svg', {
                class: 'pgraph__svg',
                role: 'img',
                tabindex: '0',
            });
            this.root.appendChild(this.svg);
            this.container.appendChild(this.root);
        }

        /**
         * Destroys the instance, removes global listeners, and removes generated DOM.
         *
         * @returns {void}
         */
        destroy() {
            window.removeEventListener('pointermove', this.handlePointerMove);
            window.removeEventListener('pointerup', this.handlePointerUp);
            this.root.remove();
            this.listeners.clear();
        }

        /**
         * Adds a listener for a PGraph event.
         *
         * Available events: `dragstart`, `input`, `change`.
         *
         * @param {string} eventName Event name.
         * @param {PGraphEventHandler} handler Function called on each emission.
         * @returns {Function} Unsubscribe function.
         *
         * @example
         * const off = graph.on('change', ({ points }) => {
         *   console.log(points);
         * });
         * off();
         */
        on(eventName, handler) {
            if (!this.listeners.has(eventName)) {
                this.listeners.set(eventName, new Set());
            }

            this.listeners.get(eventName).add(handler);
            return () => this.listeners.get(eventName).delete(handler);
        }

        /**
         * Emits an internal event and a DOM `pgraph:<eventName>` CustomEvent.
         *
         * @private
         * @param {string} eventName Short event name.
         * @param {Object} payload Data sent to listeners.
         * @returns {void}
         */
        emit(eventName, payload) {
            const handlers = this.listeners.get(eventName);

            if (handlers) {
                handlers.forEach((handler) => handler(payload));
            }

            this.container.dispatchEvent(new CustomEvent(`pgraph:${eventName}`, {
                bubbles: true,
                detail: payload,
            }));
        }

        /**
         * Updates the configuration and redraws the graph.
         *
         * @param {PGraphConfig} config Partial configuration to merge into current state.
         * @returns {void}
         */
        setConfig(config) {
            this.config = mergeConfig({ ...this.config, ...config });
            this.render();
            this.emit('change', this.getState());
        }

        /**
         * Replaces the control points.
         *
         * @param {PGraphPoint[]} points New point list.
         * @returns {void}
         */
        setPoints(points) {
            this.config.points = normalizePoints(points, this.config);
            this.render();
            this.emit('change', this.getState());
        }

        /**
         * Returns a copy of the current points.
         *
         * @returns {PGraphPoint[]} Control points.
         */
        getPoints() {
            return this.config.points.map((point) => ({ ...point }));
        }

        /**
         * Returns the current graph state.
         *
         * @returns {PGraphState} Current state.
         */
        getState() {
            return {
                config: { ...this.config, points: this.getPoints() },
                points: this.getPoints(),
            };
        }

        /**
         * Computes a Y value from the provided X value.
         *
         * @param {number} x Value on the X axis.
         * @returns {number} Matching Y value.
         */
        evaluate(x) {
            return evaluatePGraph(this.config, x);
        }

        /**
         * Interpolates the value between two points according to the configured curve.
         *
         * @private
         * @param {PGraphPoint} previous Previous point.
         * @param {PGraphPoint} next Next point.
         * @param {number} ratio Progress between 0 and 1.
         * @returns {number} Interpolated value.
         */
        interpolate(previous, next, ratio) {
            return interpolateCurve(this.config.curve, previous, next, ratio);
        }

        /**
         * Redraws the complete graph.
         *
         * @returns {void}
         */
        render() {
            const rect = this.container.getBoundingClientRect();
            this.size = {
                width: Math.max(rect.width || 640, 240),
                height: Math.max(rect.height || 320, 180),
            };

            this.svg.setAttribute('viewBox', `0 0 ${this.size.width} ${this.size.height}`);
            this.svg.replaceChildren();

            if (this.config.grid) {
                this.renderGrid();
            }

            this.renderAxes();
            this.renderAxisDetails();
            this.renderCurve();
            this.renderPoints();
        }

        /**
         * Draws the background grid.
         *
         * @private
         * @returns {void}
         */
        renderGrid() {
            const group = createSvgElement('g', { class: 'pgraph__grid' });
            const steps = this.config.gridResolution;

            for (let index = 0; index <= steps; index += 1) {
                const ratio = index / steps;
                const x = this.config.padding + (this.innerWidth() * ratio);
                const y = this.config.padding + (this.innerHeight() * ratio);

                group.appendChild(createSvgElement('line', {
                    x1: x,
                    y1: this.config.padding,
                    x2: x,
                    y2: this.size.height - this.config.padding,
                }));
                group.appendChild(createSvgElement('line', {
                    x1: this.config.padding,
                    y1: y,
                    x2: this.size.width - this.config.padding,
                    y2: y,
                }));
            }

            this.svg.appendChild(group);
        }

        /**
         * Draws axis labels, endpoint values, and optional graduations.
         *
         * @private
         * @returns {void}
         */
        renderAxisDetails() {
            if (this.config.axisGraduation) {
                this.renderAxisGraduation();
            } else if (this.config.showMinMax) {
                this.renderMinMaxValues();
            }

            this.renderAxisLabels();
        }

        /**
         * Draws the X/Y axes.
         *
         * @private
         * @returns {void}
         */
        renderAxes() {
            this.svg.appendChild(createSvgElement('path', {
                class: 'pgraph__axes',
                d: [
                    `M ${this.config.padding} ${this.config.padding}`,
                    `L ${this.config.padding} ${this.size.height - this.config.padding}`,
                    `L ${this.size.width - this.config.padding} ${this.size.height - this.config.padding}`,
                ].join(' '),
            }));
        }

        /**
         * Draws axis tick marks and their values.
         *
         * @private
         * @returns {void}
         */
        renderAxisGraduation() {
            const group = createSvgElement('g', { class: 'pgraph__graduation' });
            const xValues = this.axisValues(this.config.minX, this.config.maxX);
            const yValues = this.axisValues(this.config.minY, this.config.maxY);
            const bottom = this.size.height - this.config.padding;
            const left = this.config.padding;
            const right = this.size.width - this.config.padding;
            const tickSize = 5;

            xValues.forEach((value) => {
                const position = this.toScreen({ x: value, y: this.config.minY });

                group.appendChild(createSvgElement('line', {
                    x1: position.x,
                    y1: bottom,
                    x2: position.x,
                    y2: bottom + tickSize,
                }));
                group.appendChild(createSvgText(formatAxisValue(value), {
                    class: 'pgraph__axis-value',
                    x: position.x,
                    y: bottom + 17,
                    'text-anchor': 'middle',
                }));
            });

            yValues.forEach((value) => {
                const position = this.toScreen({ x: this.config.minX, y: value });

                group.appendChild(createSvgElement('line', {
                    x1: left - tickSize,
                    y1: position.y,
                    x2: left,
                    y2: position.y,
                }));
                group.appendChild(createSvgText(formatAxisValue(value), {
                    class: 'pgraph__axis-value',
                    x: left - 8,
                    y: position.y + 4,
                    'text-anchor': 'end',
                }));
            });

            group.appendChild(createSvgElement('line', {
                class: 'pgraph__axis-baseline',
                x1: left,
                y1: bottom,
                x2: right,
                y2: bottom,
            }));

            this.svg.appendChild(group);
        }

        /**
         * Draws min/max values for both axes.
         *
         * @private
         * @returns {void}
         */
        renderMinMaxValues() {
            const group = createSvgElement('g', { class: 'pgraph__minmax' });
            const bottom = this.size.height - this.config.padding;
            const top = this.config.padding;
            const left = this.config.padding;
            const right = this.size.width - this.config.padding;

            group.appendChild(createSvgText(formatAxisValue(this.config.minX), {
                class: 'pgraph__axis-value',
                x: left,
                y: bottom + 17,
                'text-anchor': 'middle',
            }));
            group.appendChild(createSvgText(formatAxisValue(this.config.maxX), {
                class: 'pgraph__axis-value',
                x: right,
                y: bottom + 17,
                'text-anchor': 'middle',
            }));
            group.appendChild(createSvgText(formatAxisValue(this.config.minY), {
                class: 'pgraph__axis-value',
                x: left - 8,
                y: bottom + 4,
                'text-anchor': 'end',
            }));
            group.appendChild(createSvgText(formatAxisValue(this.config.maxY), {
                class: 'pgraph__axis-value',
                x: left - 8,
                y: top + 4,
                'text-anchor': 'end',
            }));

            this.svg.appendChild(group);
        }

        /**
         * Draws optional X/Y axis labels.
         *
         * @private
         * @returns {void}
         */
        renderAxisLabels() {
            if (!this.config.labelX && !this.config.labelY) {
                return;
            }

            const group = createSvgElement('g', { class: 'pgraph__labels' });
            const centerX = this.config.padding + (this.innerWidth() / 2);
            const centerY = this.config.padding + (this.innerHeight() / 2);

            if (this.config.labelX) {
                group.appendChild(createSvgText(this.config.labelX, {
                    class: 'pgraph__axis-label pgraph__axis-label--x',
                    x: centerX,
                    y: this.size.height - 5,
                    'text-anchor': 'middle',
                }));
            }

            if (this.config.labelY) {
                group.appendChild(createSvgText(this.config.labelY, {
                    class: 'pgraph__axis-label pgraph__axis-label--y',
                    x: 13,
                    y: centerY,
                    transform: `rotate(-90 13 ${centerY})`,
                    'text-anchor': 'middle',
                }));
            }

            this.svg.appendChild(group);
        }

        /**
         * Draws the curve.
         *
         * @private
         * @returns {void}
         */
        renderCurve() {
            const path = createSvgElement('path', {
                class: 'pgraph__curve',
                d: this.createPath(),
            });

            this.svg.appendChild(path);
        }

        /**
         * Draws the draggable handles.
         *
         * @private
         * @returns {void}
         */
        renderPoints() {
            const group = createSvgElement('g', { class: 'pgraph__points' });

            this.config.points.forEach((point, index) => {
                const position = this.toScreen(point);
                const handle = createSvgElement('circle', {
                    class: `pgraph__point${point.fixed ? ' pgraph__point--fixed' : ''}`,
                    cx: position.x,
                    cy: position.y,
                    r: 6,
                    tabindex: point.fixed ? -1 : 0,
                    'data-index': index,
                });

                handle.addEventListener('pointerdown', (event) => this.handlePointerDown(event, index));
                group.appendChild(handle);
            });

            this.svg.appendChild(group);
        }

        /**
         * Creates the SVG path for the configured curve.
         *
         * @private
         * @returns {string} SVG path `d` attribute.
         */
        createPath() {
            const points = this.config.points.map((point) => this.toScreen(point));
            const [first, ...rest] = points;

            if (!first) {
                return '';
            }

            const commands = [`M ${first.x} ${first.y}`];

            rest.forEach((point, index) => {
                const previous = points[index];

                if (this.config.curve === 'step') {
                    const middleX = previous.x + ((point.x - previous.x) / 2);
                    commands.push(`L ${middleX} ${previous.y}`, `L ${middleX} ${point.y}`, `L ${point.x} ${point.y}`);
                    return;
                }

                if (this.config.curve === 'bezier' || this.config.curve === 'smooth') {
                    const controlOffset = (point.x - previous.x) / 2;
                    commands.push(`C ${previous.x + controlOffset} ${previous.y}, ${point.x - controlOffset} ${point.y}, ${point.x} ${point.y}`);
                    return;
                }

                commands.push(`L ${point.x} ${point.y}`);
            });

            return commands.join(' ');
        }

        /**
         * Starts dragging a point.
         *
         * @private
         * @param {PointerEvent} event Pointer event.
         * @param {number} index Point index.
         * @returns {void}
         */
        handlePointerDown(event, index) {
            const point = this.config.points[index];

            if (point.fixed) {
                return;
            }

            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            this.activePointIndex = index;
            window.addEventListener('pointermove', this.handlePointerMove);
            window.addEventListener('pointerup', this.handlePointerUp);
            this.emit('dragstart', { point: { ...point }, index });
        }

        /**
         * Updates the active point while dragging.
         *
         * @private
         * @param {PointerEvent} event Pointer event.
         * @returns {void}
         */
        handlePointerMove(event) {
            if (this.activePointIndex === null) {
                return;
            }

            const point = this.config.points[this.activePointIndex];
            const nextPoint = this.fromScreen(this.pointerPosition(event));

            if (!point.lockX) {
                const previous = this.config.points[this.activePointIndex - 1];
                const next = this.config.points[this.activePointIndex + 1];
                const minX = previous ? previous.x : this.config.minX;
                const maxX = next ? next.x : this.config.maxX;
                point.x = this.snap(clamp(nextPoint.x, minX, maxX));
            }

            if (!point.lockY) {
                point.y = this.snap(clamp(nextPoint.y, this.config.minY, this.config.maxY));
            }

            this.render();
            this.emit('input', { point: { ...point }, index: this.activePointIndex, value: point.y });
        }

        /**
         * Ends dragging for the active point.
         *
         * @private
         * @returns {void}
         */
        handlePointerUp() {
            if (this.activePointIndex === null) {
                return;
            }

            const index = this.activePointIndex;
            const point = this.config.points[index];
            this.activePointIndex = null;
            window.removeEventListener('pointermove', this.handlePointerMove);
            window.removeEventListener('pointerup', this.handlePointerUp);
            this.emit('change', { point: { ...point }, index, points: this.getPoints() });
        }

        /**
         * Converts a pointer position to SVG coordinates.
         *
         * @private
         * @param {PointerEvent} event Pointer event.
         * @returns {{x: number, y: number}} Position in the SVG coordinate system.
         */
        pointerPosition(event) {
            const rect = this.svg.getBoundingClientRect();
            const scaleX = this.size.width / rect.width;
            const scaleY = this.size.height / rect.height;

            return {
                x: (event.clientX - rect.left) * scaleX,
                y: (event.clientY - rect.top) * scaleY,
            };
        }

        /**
         * Converts a data point to screen position.
         *
         * @private
         * @param {PGraphPoint} point Data point.
         * @returns {{x: number, y: number}} Position in SVG pixels.
         */
        toScreen(point) {
            const xRatio = (point.x - this.config.minX) / (this.config.maxX - this.config.minX || 1);
            const yRatio = (point.y - this.config.minY) / (this.config.maxY - this.config.minY || 1);

            return {
                x: this.config.padding + (this.innerWidth() * xRatio),
                y: this.size.height - this.config.padding - (this.innerHeight() * yRatio),
            };
        }

        /**
         * Converts a screen position to a data point.
         *
         * @private
         * @param {{x: number, y: number}} position Position in SVG pixels.
         * @returns {{x: number, y: number}} Point in data coordinates.
         */
        fromScreen(position) {
            const xRatio = (position.x - this.config.padding) / this.innerWidth();
            const yRatio = (this.size.height - this.config.padding - position.y) / this.innerHeight();

            return {
                x: this.config.minX + ((this.config.maxX - this.config.minX) * xRatio),
                y: this.config.minY + ((this.config.maxY - this.config.minY) * yRatio),
            };
        }

        /**
         * Returns display values for one axis.
         *
         * @private
         * @param {number} min Minimum axis value.
         * @param {number} max Maximum axis value.
         * @returns {number[]} Axis values including min and max.
         */
        axisValues(min, max) {
            const resolution = this.config.axisResolution || ((max - min) / 4) || 1;
            const values = [min];
            let value = min + resolution;

            while (value < max && values.length < MAX_AXIS_VALUES) {
                values.push(value);
                value += resolution;
            }

            if (values[values.length - 1] !== max) {
                values.push(max);
            }

            return values;
        }

        /**
         * Available drawing width, excluding internal padding.
         *
         * @private
         * @returns {number} Inner width.
         */
        innerWidth() {
            return this.size.width - (this.config.padding * 2);
        }

        /**
         * Available drawing height, excluding internal padding.
         *
         * @private
         * @returns {number} Inner height.
         */
        innerHeight() {
            return this.size.height - (this.config.padding * 2);
        }

        /**
         * Applies configured snapping to a value.
         *
         * @private
         * @param {number} value Raw value.
         * @returns {number} Snapped value, or raw value when `snap` is disabled.
         */
        snap(value) {
            const step = Number(this.config.snap);

            if (!Number.isFinite(step) || step <= 0) {
                return value;
            }

            return Math.round(value / step) * step;
        }
    }

    /**
     * Custom element `<p-graph>`.
     *
     * The configuration can be passed as JSON through the `config` attribute.
     *
     * @example
     * <p-graph config='{"curve":"linear","points":[{"x":0,"y":0},{"x":1,"y":1}]}'></p-graph>
     */
    class PGraphElement extends HTMLElementBase {
        /**
         * Initializes the component when it is attached to the DOM.
         *
         * @returns {void}
         */
        connectedCallback() {
            if (this.graph) {
                return;
            }

            const config = this.parseConfig();
            this.graph = new PGraph(this, config);
        }

        /**
         * Cleans up the instance when the component leaves the DOM.
         *
         * @returns {void}
         */
        disconnectedCallback() {
            if (this.graph) {
                this.graph.destroy();
                this.graph = null;
            }
        }

        /**
         * Reads and parses the JSON `config` attribute.
         *
         * @returns {PGraphConfig} Configuration read from the attribute.
         */
        parseConfig() {
            const rawConfig = this.getAttribute('config');

            if (!rawConfig) {
                return {};
            }

            try {
                return JSON.parse(rawConfig);
            } catch (error) {
                console.warn('Invalid p-graph config JSON.', error);
                return {};
            }
        }
    }

    /**
     * Creates a new PGraph instance.
     *
     * @param {HTMLElement} container Element where the graph will be rendered.
     * @param {PGraphConfig} [config={}] Initial configuration.
     * @returns {PGraph} Created instance.
     */
    function createPGraph(container, config) {
        return new PGraph(container, config);
    }

    return {
        PGraph,
        PGraphElement,
        createPGraph,
        evaluatePGraph,
    };
});
