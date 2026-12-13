import {
  cloneElement,
  createContext,
  useContext,
  type ReactElement,
  type ReactNode,
} from "react";

export const FieldIssue = createContext<
  { field: string; message: string } | undefined
>(undefined);

export function CheckField({
  field,
  label,
  children,
}: {
  field: string;
  label: ReactNode;
  children: ReactElement<{
    id?: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
  }>;
}) {
  const issue = useContext(FieldIssue);
  const id = `board-${field}`;
  const errorId = `${id}-error`;
  const invalid = issue?.field === field;
  const description =
    [children.props["aria-describedby"], invalid ? errorId : undefined]
      .filter(Boolean)
      .join(" ") || undefined;
  return (
    <>
      <label htmlFor={id}>
        {label}
        {cloneElement(children, {
          id,
          "aria-invalid": invalid || undefined,
          "aria-describedby": description,
        })}
      </label>
      {invalid && (
        <small className="field-error" id={errorId}>
          {issue.message}
        </small>
      )}
    </>
  );
}
