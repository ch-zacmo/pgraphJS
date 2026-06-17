const test = require('node:test');
const assert = require('node:assert/strict');
const { createPGraph, evaluatePGraph } = require('../src/js/pgraph.js');

function createElementStub(name) {
    return {
        name,
        attributes: {},
        children: [],
        textContent: '',
        setAttribute(key, value) {
            this.attributes[key] = value;
        },
        appendChild(child) {
            child.parent = this;
            this.children.push(child);
            return child;
        },
        replaceChildren(...children) {
            children.forEach((child) => {
                child.parent = this;
            });
            this.children = children;
        },
        addEventListener() {},
        getBoundingClientRect() {
            return { width: 500, height: 300 };
        },
        remove() {},
    };
}

function findElements(element, predicate, matches = []) {
    if (predicate(element)) {
        matches.push(element);
    }

    element.children.forEach((child) => findElements(child, predicate, matches));

    return matches;
}

function createContainerStub() {
    const container = createElementStub('div');

    container.getBoundingClientRect = () => ({ width: 500, height: 300 });
    container.dispatchEvent = () => {};

    return container;
}

global.document = {
    createElement: createElementStub,
    createElementNS(_namespace, name) {
        return createElementStub(name);
    },
};

test('evaluatePGraph linearly interpolates between points', () => {
    const value = evaluatePGraph({
        points: [
            { x: 0, y: 0 },
            { x: 10, y: 20 },
        ],
    }, 5);

    assert.equal(value, 10);
});

test('evaluatePGraph clamps x values to the configured range', () => {
    const config = {
        minX: 0,
        maxX: 100,
        minY: 0,
        maxY: 100,
        points: [
            { x: 25, y: 40 },
            { x: 75, y: 80 },
        ],
    };

    assert.equal(evaluatePGraph(config, -10), 40);
    assert.equal(evaluatePGraph(config, 110), 80);
});

test('evaluatePGraph sorts points before evaluating', () => {
    const value = evaluatePGraph({
        minX: 0,
        maxX: 10,
        minY: 0,
        maxY: 100,
        points: [
            { x: 10, y: 100 },
            { x: 0, y: 0 },
            { x: 5, y: 50 },
        ],
    }, 7.5);

    assert.equal(value, 75);
});

test('evaluatePGraph keeps step curves at the previous point value', () => {
    const value = evaluatePGraph({
        curve: 'step',
        points: [
            { x: 0, y: 2 },
            { x: 10, y: 8 },
        ],
    }, 5);

    assert.equal(value, 2);
});

test('evaluatePGraph eases smooth curves', () => {
    const value = evaluatePGraph({
        curve: 'smooth',
        points: [
            { x: 0, y: 0 },
            { x: 10, y: 100 },
        ],
    }, 2.5);

    assert.equal(value, 15.625);
});

test('evaluatePGraph fills missing points when pointCount is larger', () => {
    const value = evaluatePGraph({
        pointCount: 3,
        points: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
        ],
    }, 0.5);

    assert.equal(value, 0.5);
});

test('createPGraph renders labels, min/max values, graduations, and configurable grid', () => {
    const graph = createPGraph(createContainerStub(), {
        minX: 0,
        maxX: 10,
        minY: 0,
        maxY: 20,
        labelX: 'Time',
        labelY: 'Value',
        showMinMax: true,
        axisGraduation: true,
        axisResolution: 5,
        gridResolution: 2,
        points: [
            { x: 0, y: 0 },
            { x: 10, y: 20 },
        ],
    });

    const gridLines = findElements(graph.svg, (element) => element.name === 'line'
        && element.parent
        && element.parent.attributes.class === 'pgraph__grid');
    const labels = findElements(graph.svg, (element) => element.name === 'text')
        .map((element) => element.textContent);

    assert.equal(gridLines.length, 6);
    assert(labels.includes('Time'));
    assert(labels.includes('Value'));
    assert(labels.includes('0'));
    assert(labels.includes('5'));
    assert(labels.includes('10'));
    assert(labels.includes('20'));
    assert.equal(graph.getState().config.gridResolution, 2);
});
