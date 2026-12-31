import { relationship, relationshipName } from "@company/shared";
import type { Relationship } from "@company/shared";
import { Picker } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { RelationshipIcon } from "./icons.tsx";

const relationshipOptions = relationship.options.map((value) => ({
  value,
  label: relationshipName[value],
  icon: <RelationshipIcon relationship={value} />,
}));
export const RelationshipPicker = (props: PickerProps<Relationship>) => (
  <Picker label="Relationship" options={relationshipOptions} {...props} />
);
