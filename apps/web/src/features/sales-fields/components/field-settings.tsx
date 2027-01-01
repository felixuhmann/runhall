import { salesKind } from "@company/shared";
import type { SalesKind } from "@company/shared";
import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { Loaded } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { customerViewName } from "@/features/customers/model/address";
import { NewFieldDialog } from "@/features/sales-fields/components/new-field-dialog";
import { useFieldValues } from "@/features/sales-fields/hooks/use-field-values";
import { useIsSalesEditor } from "@/features/sales-fields/hooks/use-sales-settings";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { ChoiceList, NewChoice } from "./choice-list.tsx";
import { FieldList } from "./field-list.tsx";

export function Fields() {
  const isEditor = useIsSalesEditor();
  const [kind, setKind] = useState<SalesKind>("deal");
  const { query, fields } = useFields(kind);
  const values = useFieldValues(kind);
  /** The field whose choices are shown. */
  const [openId, setOpenId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const open = fields.find(({ id }) => id === openId);
  const close = () => {
    setIsAdding(false);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="wrap-anywhere">
          {open ? `Choices of ${open.name}` : "Fields"}
        </CardTitle>
        <CardDescription>
          {open
            ? "What people and agents can choose, in this order."
            : "What your team wants to know besides the usual. Everyone and every agent can fill them in."}
          {isEditor ? null : " Only the owner and admins can change them."}
        </CardDescription>
        {isEditor ? (
          <CardAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setIsAdding(true);
              }}
            >
              <Plus aria-hidden data-icon="inline-start" />
              {open ? "New choice" : "New field"}
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-3">
          {open ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="justify-self-start"
                onClick={() => {
                  setOpenId(null);
                }}
              >
                <ArrowLeft aria-hidden data-icon="inline-start" />
                All fields
              </Button>
              <ChoiceList field={open} values={values} />
            </>
          ) : (
            <>
              <Tabs
                value={kind}
                onValueChange={(next) => {
                  setKind(salesKind.catch(kind).parse(next));
                }}
              >
                <TabsList aria-label="Fields of">
                  {(["deal", "company", "contact"] as const).map((each) => (
                    <TabsTrigger key={each} value={each}>
                      {customerViewName[each].all}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <Loaded query={query}>
                {() => <FieldList kind={kind} fields={fields} values={values} onOpen={setOpenId} />}
              </Loaded>
            </>
          )}
        </div>
      </CardContent>
      {isAdding && open ? <NewChoice field={open} onClose={close} /> : null}
      {isAdding && !open ? <NewFieldDialog kind={kind} onClose={close} /> : null}
    </Card>
  );
}
