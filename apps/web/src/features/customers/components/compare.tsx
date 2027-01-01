import { isToChoose, movesInWords } from "@company/shared";
import type { MergePreview, MergeProperty } from "@company/shared";
import { useId } from "react";
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatNames } from "@/lib/format/names";

/** On a narrow screen the name stands above the two values. */
const Row = ({ name, children }: { name: ReactNode; children: ReactNode }) => (
  <div className="grid gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-5">
    {name}
    <div className="min-w-0 sm:col-span-4">{children}</div>
  </div>
);

export const ComparedProperties = ({
  preview: { stays, other, properties },
  take,
  onChange,
}: {
  preview: MergePreview;
  take: Array<string>;
  onChange: (take: Array<string>) => void;
}) => (
  <div className="grid divide-y rounded-lg border text-sm">
    <Row name={<span className="max-sm:hidden" />}>
      <div className="grid grid-cols-2 gap-2 font-medium">
        <span>{stays.name}</span>
        <span>{other.name}</span>
      </div>
    </Row>
    {properties.map((property) => (
      <Property
        key={property.key}
        property={property}
        isTaken={take.includes(property.key)}
        onChange={(isTaken) => {
          const others = take.filter((key) => key !== property.key);
          onChange(isTaken ? [...others, property.key] : others);
        }}
      />
    ))}
  </div>
);

function Property({
  property,
  isTaken,
  onChange,
}: {
  property: MergeProperty;
  isTaken: boolean;
  onChange: (isTaken: boolean) => void;
}) {
  const id = useId();
  const { label, stays, other } = property;
  const name = (
    <span id={id} className="text-muted-foreground">
      {label}
    </span>
  );
  return (
    <Row name={name}>
      {isToChoose(property) ? (
        <RadioGroup
          aria-labelledby={id}
          className="grid-cols-2"
          value={isTaken ? "other" : "stays"}
          onValueChange={(next) => {
            onChange(next === "other");
          }}
        >
          {(["stays", "other"] as const).map((side) => (
            <div key={side} className="flex min-w-0 items-start gap-2">
              <RadioGroupItem id={`${id}-${side}`} value={side} />
              <Label htmlFor={`${id}-${side}`} className="min-w-0 wrap-anywhere">
                {property[side]}
              </Label>
            </div>
          ))}
        </RadioGroup>
      ) : (
        <div role="group" aria-labelledby={id} className="grid grid-cols-2 gap-2">
          <span>{stays ?? "–"}</span>
          <span>{other ?? "–"}</span>
        </div>
      )}
    </Row>
  );
}

/** What nobody chooses. */
export function WhatMoves({ preview }: { preview: MergePreview }) {
  const { stays, other, agents } = preview;
  const moves = movesInWords(preview);
  return (
    <div className="grid gap-1 text-sm text-muted-foreground">
      <p>
        {moves.length > 0
          ? `${formatNames(moves)} of ${other.name} ${moves.length === 1 && moves[0]?.startsWith("1 ") ? "goes" : "go"} to ${stays.name}. `
          : ""}
        What only one of them has is kept, and so are the labels, addresses, links and followers of
        both. Old links to {other.name} open {stays.name}.
      </p>
      {agents.length > 0 ? (
        <p>
          {formatNames(agents)} {agents.length === 1 ? "works" : "work"} on both. The thread about{" "}
          {stays.name} stays the one for it, and the one about {other.name} becomes an ordinary
          thread.
        </p>
      ) : null}
    </div>
  );
}
