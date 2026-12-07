export type TorqueCurvePoint = {
  rpm: number;
  torqueNm: number;
};

export class TorqueCurve {
  private readonly points: TorqueCurvePoint[];

  constructor(points: TorqueCurvePoint[]) {
    this.points = [...points].sort((a, b) => a.rpm - b.rpm);
  }

  sample(rpm: number) {
    if (this.points.length === 0) return 0;
    if (rpm <= this.points[0].rpm) return this.points[0].torqueNm;

    const lastPoint = this.points[this.points.length - 1];
    if (rpm >= lastPoint.rpm) return lastPoint.torqueNm;

    for (let index = 1; index < this.points.length; index += 1) {
      const previous = this.points[index - 1];
      const next = this.points[index];
      if (rpm > next.rpm) continue;

      const span = next.rpm - previous.rpm;
      const ratio = span > 0 ? (rpm - previous.rpm) / span : 0;
      return previous.torqueNm + (next.torqueNm - previous.torqueNm) * ratio;
    }

    return lastPoint.torqueNm;
  }
}
