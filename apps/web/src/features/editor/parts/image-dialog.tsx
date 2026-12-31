import { zodResolver } from "@hookform/resolvers/zod";
import { ImagePlus } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { addressFrom } from "@/features/pages/model/address";
import type { PanelProps } from "./panel-props.ts";

const imageInput = z.object({
  address: z
    .string()
    .refine((text) => /^https?:/iu.test(addressFrom(text) ?? ""), "Enter a web address."),
  words: z.string().trim(),
});

export function ImageDialog({ session: { editor }, onClose }: PanelProps) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(imageInput),
    defaultValues: { address: "", words: "" },
  });
  const insert = handleSubmit(({ address, words }) => {
    onClose();
    const attrs = { src: addressFrom(address), alt: words };
    editor.chain().focus().insertContent({ type: "image", attrs }).run();
  });
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add an image</DialogTitle>
          <DialogDescription>
            It shows as a link, so its website does not learn who reads this.
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(event) => void insert(event)}>
          <FieldGroup>
            <FormField label="Address" error={formState.errors.address?.message}>
              {(control) => (
                <Input {...control} {...register("address")} autoComplete="off" inputMode="url" />
              )}
            </FormField>
            <FormField label="Description" hint="What the image shows.">
              {(control) => <Input {...control} {...register("words")} autoComplete="off" />}
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit">
                <ImagePlus aria-hidden data-icon="inline-start" />
                Add image
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
