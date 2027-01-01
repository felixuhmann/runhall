import { Combobox as Grid } from "@base-ui/react";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxList,
} from "@/components/ui/combobox";
import { faceName, findFaces } from "@/features/agents/model/faces";
import { AgentFace } from "@/features/people/parts/names";

const COLUMNS = 8;

const rowsOf = (faces: Array<string>) =>
  Array.from({ length: Math.ceil(faces.length / COLUMNS) }, (_, row) =>
    faces.slice(row * COLUMNS, (row + 1) * COLUMNS),
  );

const restingLook = (isChosen: boolean) => (isChosen ? "outline" : "ghost");

/** Any emoji works. The search finds the listed ones by a word, and takes another one as it is. */
export function FacePicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (face: string) => void;
}) {
  const [search, setSearch] = useState("");
  const found = findFaces(search);
  return (
    <Combobox
      grid
      items={found}
      // The search already did it.
      filter={null}
      value={value}
      onValueChange={(face) => {
        if (face) {
          onChange(face);
        }
      }}
      inputValue={search}
      onInputValueChange={setSearch}
      autoHighlight
    >
      <Grid.Trigger
        id={id}
        aria-label={`Face: ${faceName(value)}`}
        render={<Button variant="outline" />}
      >
        <AgentFace face={value} />
        <ChevronDown aria-hidden data-icon="inline-end" />
      </Grid.Trigger>
      <ComboboxContent className="w-auto">
        <ComboboxInput
          showTrigger={false}
          placeholder="Search, or type an emoji"
          aria-label="Search faces"
        />
        <ComboboxEmpty>No face matches.</ComboboxEmpty>
        <ComboboxList>
          {rowsOf(found).map((row) => (
            <Grid.Row key={row[0]} className="flex">
              {row.map((face) => (
                <Grid.Item
                  key={face}
                  value={face}
                  aria-label={faceName(face)}
                  title={faceName(face)}
                  render={(props, { highlighted, selected }) => (
                    <Button
                      {...props}
                      variant={highlighted ? "secondary" : restingLook(selected)}
                      // oxlint-disable-next-line runhall/named-icon -- An option of a list, which names itself.
                      size="icon"
                    />
                  )}
                >
                  <AgentFace face={face} />
                </Grid.Item>
              ))}
            </Grid.Row>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
