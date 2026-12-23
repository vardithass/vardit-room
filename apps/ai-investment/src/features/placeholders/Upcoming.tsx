import { Card } from '../../ui/kit';

/** Honest placeholder: these modules are planned for later phases and show no invented content. */
export function Upcoming({ title, phase, items }: { title: string; phase: number; items: string[] }) {
  return (
    <Card title={title}>
      <p className="text-sm">המסך הזה ייבנה בשלב {phase}. בשלב 1 אין בו תוכן, ולכן הוא לא מציג נתונים.</p>
      <ul className="mt-2 list-inside list-disc text-sm text-muted">{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </Card>
  );
}
