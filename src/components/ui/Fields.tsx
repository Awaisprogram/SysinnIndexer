import type { InputHTMLAttributes, SelectHTMLAttributes } from "react";

export type SelectOption = string | [value: string, label: string];

export function Field({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="field">
      {label}
      <input {...input} />
    </label>
  );
}

export function SelectField({
  label,
  options,
  ...select
}: { label: string; options: SelectOption[] } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="field">
      {label}
      <select {...select}>
        <Options options={options} />
      </select>
    </label>
  );
}

export function Options({ options }: { options: SelectOption[] }) {
  return (
    <>
      {options.map((o) => {
        const [value, label] = Array.isArray(o) ? o : [o, o];
        return (
          <option key={value} value={value}>
            {label}
          </option>
        );
      })}
    </>
  );
}

export function CheckField({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="check">
      <input type="checkbox" {...input} />
      {label}
    </label>
  );
}
