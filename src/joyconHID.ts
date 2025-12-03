/*
 * Minimal Joy-Con WebHID reader to extract IMU-based orientation.
 * Inspired by joycon-robotics Python implementation.
 */

const JOYCON_VENDOR_ID = 0x057e;
const JOYCON_PRODUCT_IDS = [
  0x2006, // Joy-Con (L)
  0x2007, // Joy-Con (R)
  0x2008, // Joy-Con (L) - Charging Grip
  0x2009, // Joy-Con (R) - Charging Grip
  0x200e, // Joy-Con (L) new revision
  0x200f, // Joy-Con (R) new revision
];

const RUMBLE_DATA = new Uint8Array([0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40]);
const REPORT_STANDARD_FULL = 0x30;
const OUTPUT_REPORT_ID = 0x01;

const ACCEL_SCALE = 4.0 / 0x4000; // g per digit (assuming ±4g)
const GYRO_SCALE = 0.0001694; // degrees per microsecond (?)
const RAD_PER_DEG = Math.PI / 180;

export type JoyConOrientation = {
  rollDeg: number;
  pitchDeg: number;
  yawDeg: number;
};

export type OrientationListener = (orientation: JoyConOrientation) => void;

class LowPassFilter {
  private alpha: number;
  private prevValue = 0;

  constructor(alpha: number) {
    this.alpha = alpha;
  }

  update(value: number): number {
    this.prevValue = this.alpha * value + (1 - this.alpha) * this.prevValue;
    return this.prevValue;
  }
}

class AttitudeEstimator {
  private pitch = 0;
  private roll = 0;
  private yaw = 0;
  private readonly dt = 0.01;
  private readonly alpha = 0.55;
  private readonly lpfPitch = new LowPassFilter(0.05);
  private readonly lpfRoll = new LowPassFilter(0.05);

  private directionX: [number, number, number] = [1, 0, 0];
  private directionY: [number, number, number] = [0, 1, 0];
  private directionZ: [number, number, number] = [0, 0, 1];

  private rotate(axis: [number, number, number], angle: number) {
    if (angle === 0) return;
    const [ax, ay, az] = axis;
    const norm = Math.hypot(ax, ay, az) || 1;
    const ux = ax / norm;
    const uy = ay / norm;
    const uz = az / norm;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);

    const rotMatrix = [
      [
        cos + ux * ux * (1 - cos),
        ux * uy * (1 - cos) - uz * sin,
        ux * uz * (1 - cos) + uy * sin,
      ],
      [
        uy * ux * (1 - cos) + uz * sin,
        cos + uy * uy * (1 - cos),
        uy * uz * (1 - cos) - ux * sin,
      ],
      [
        uz * ux * (1 - cos) - uy * sin,
        uz * uy * (1 - cos) + ux * sin,
        cos + uz * uz * (1 - cos),
      ],
    ];

    const apply = (vec: [number, number, number]): [number, number, number] => {
      return [
        rotMatrix[0][0] * vec[0] + rotMatrix[0][1] * vec[1] + rotMatrix[0][2] * vec[2],
        rotMatrix[1][0] * vec[0] + rotMatrix[1][1] * vec[1] + rotMatrix[1][2] * vec[2],
        rotMatrix[2][0] * vec[0] + rotMatrix[2][1] * vec[1] + rotMatrix[2][2] * vec[2],
      ];
    };

    this.directionX = apply(this.directionX);
    this.directionY = apply(this.directionY);
    this.directionZ = apply(this.directionZ);
  }

  update(gyroRad: [number, number, number], accelG: [number, number, number]): JoyConOrientation {
    const [axRaw, ayRaw, azRaw] = accelG;
    const ax = axRaw * Math.PI;
    const ay = ayRaw * Math.PI;
    const az = azRaw * Math.PI;

    const rollAcc = Math.atan2(ay, -az);
    const pitchAcc = Math.atan2(ax, Math.sqrt(ay * ay + az * az));

    const [gx, gy, gz] = gyroRad;

    this.pitch += gy * this.dt;
    this.roll -= gx * this.dt;

    this.pitch = this.alpha * this.pitch + (1 - this.alpha) * pitchAcc;
    this.roll = this.alpha * this.roll + (1 - this.alpha) * rollAcc;

    this.pitch = this.lpfPitch.update(this.pitch);
    this.roll = this.lpfRoll.update(this.roll);

    this.rotate(this.directionX, gx * (-1 / 86));
    this.rotate(this.directionY, gy * (-1 / 86));
    this.rotate(this.directionZ, gz * (-1 / 86));

    this.yaw = -this.directionX[1] * (Math.PI / 1.5);
    const roll = this.roll * (Math.PI / 1.5);
    const pitch = this.pitch * (Math.PI / 1.5);

    const rollDeg = roll * (180 / Math.PI);
    const pitchDeg = pitch * (180 / Math.PI);
    const yawDeg = this.yaw * (180 / Math.PI);

    return { rollDeg, pitchDeg, yawDeg };
  }
}

export class JoyConHIDManager {
  private static instance: JoyConHIDManager | null = null;

  static getInstance(): JoyConHIDManager {
    if (!JoyConHIDManager.instance) {
      JoyConHIDManager.instance = new JoyConHIDManager();
    }
    return JoyConHIDManager.instance;
  }

  private device: HIDDevice | null = null;
  private packetNumber = 0;
  private estimator = new AttitudeEstimator();
  private orientationListeners: Map<number, OrientationListener> = new Map();
  private controllerIndex = 0;
  private invertYZ = 1;

  async connect(controllerIndex: number): Promise<void> {
    if (!('hid' in navigator)) {
      throw new Error('当前浏览器不支持 WebHID，请使用最新的 Chrome 或 Edge。');
    }

    const devices = await navigator.hid.requestDevice({
      filters: JOYCON_PRODUCT_IDS.map((productId) => ({ vendorId: JOYCON_VENDOR_ID, productId })),
    });

    if (!devices || devices.length === 0) {
      throw new Error('未选择 Joy-Con 设备。');
    }

    const device = devices[0];
    await device.open();
    this.device = device;
    this.packetNumber = 0;
    this.controllerIndex = controllerIndex;
    this.invertYZ = device.productId === 0x2006 || device.productId === 0x2008 || device.productId === 0x200e ? -1 : 1;

    device.addEventListener('inputreport', this.handleInputReport);

    await this.enableSensors();
  }

  disconnect() {
    if (this.device) {
      this.device.removeEventListener('inputreport', this.handleInputReport);
      if (this.device.opened) {
        this.device.close();
      }
    }
    this.device = null;
  }

  onOrientation(index: number, listener: OrientationListener) {
    this.orientationListeners.set(index, listener);
  }

  offOrientation(index: number) {
    this.orientationListeners.delete(index);
  }

  private handleInputReport = (event: HIDInputReportEvent) => {
    const { reportId, data } = event;

    if (reportId !== REPORT_STANDARD_FULL) {
      return;
    }

    if (!this.orientationListeners.has(this.controllerIndex)) {
      return;
    }

    const listener = this.orientationListeners.get(this.controllerIndex);
    if (!listener) return;

    // Each report contains three sets of IMU samples (accel+gyro)
    const sampleCount = 3;
    let lastOrientation: JoyConOrientation | null = null;

    for (let i = 0; i < sampleCount; i += 1) {
      const base = 12 + i * 12;
      const accelX = data.getInt16(base, true);
      const accelY = data.getInt16(base + 2, true) * this.invertYZ;
      const accelZ = data.getInt16(base + 4, true) * this.invertYZ;
      const gyroX = data.getInt16(base + 6, true);
      const gyroY = data.getInt16(base + 8, true) * this.invertYZ;
      const gyroZ = data.getInt16(base + 10, true) * this.invertYZ;

      const accel = [accelX * ACCEL_SCALE, accelY * ACCEL_SCALE, accelZ * ACCEL_SCALE] as [number, number, number];
      const gyroRad = [
        gyroX * GYRO_SCALE * RAD_PER_DEG,
        gyroY * GYRO_SCALE * RAD_PER_DEG,
        gyroZ * GYRO_SCALE * RAD_PER_DEG,
      ] as [number, number, number];

      lastOrientation = this.estimator.update(gyroRad, accel);
    }

    if (lastOrientation) {
      listener(lastOrientation);
    }
  };

  private async enableSensors() {
    if (!this.device) return;

    await this.sendSubcommand(0x40, new Uint8Array([0x01]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await this.sendSubcommand(0x03, new Uint8Array([0x30]));
  }

  private async sendSubcommand(subcommand: number, argument: Uint8Array) {
    if (!this.device) return;

    const payload = new Uint8Array(10 + argument.length);
    payload[0] = this.packetNumber & 0x0f;
    payload.set(RUMBLE_DATA, 1);
    payload[9] = subcommand;
    payload.set(argument, 10);

    await this.device.sendReport(OUTPUT_REPORT_ID, payload);
    this.packetNumber = (this.packetNumber + 1) & 0x0f;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export const joyConHIDManager = JoyConHIDManager.getInstance();
