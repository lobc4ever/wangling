import { Color, director, Director, gfx, Label, Node, UITransform, Widget } from 'cc';
import type { TelemetryHost } from './PerfTelemetry';

/** Mount on a safe-area UI node whose layer is visible to the UI camera. */
export function cocosTelemetryHost(parent: Node, heapBytes?: () => number | undefined): TelemetryHost {
  let label: Label | undefined;
  let counters = { drawCalls: 0, triangles: 0, heapBytes: undefined as number | undefined };
  return {
    afterDraw(callback) {
      director.on(Director.EVENT_AFTER_DRAW, callback);
      return () => director.off(Director.EVENT_AFTER_DRAW, callback);
    },
    counters() {
      const device = director.root?.device;
      if (!device) return {};
      counters.drawCalls = device.numDrawCalls;
      counters.triangles = device.numTris;
      counters.heapBytes = heapBytes?.();
      return counters;
    },
    webgl() {
      const api = director.root?.device.gfxAPI;
      if (api === gfx.API.WEBGL2) return 'WebGL 2';
      if (api === gfx.API.WEBGL) return 'WebGL 1';
      return null;
    },
    panel(text) {
      if (text === null) {
        label?.node.destroy();
        label = undefined;
      } else {
        if (!label) {
          const node = new Node('PerfTelemetry');
          node.layer = parent.layer;
          parent.addChild(node);
          node.addComponent(UITransform).setAnchorPoint(0, 1);
          const widget = node.addComponent(Widget);
          widget.isAlignTop = widget.isAlignLeft = true;
          widget.top = widget.left = 8;
          label = node.addComponent(Label);
          label.fontSize = 13;
          label.lineHeight = 17;
          label.color = new Color(250, 250, 250);
          label.enableOutline = true;
          label.outlineColor = new Color(20, 20, 20);
          label.outlineWidth = 2;
          widget.updateAlignment();
        }
        label.string = text;
      }
    },
  };
}
