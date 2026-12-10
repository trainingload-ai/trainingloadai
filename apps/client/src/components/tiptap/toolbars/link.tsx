"use client";
// @ts-nocheck
import { PopoverClose } from "@radix-ui/react-popover";
import { Cancel01Icon, Delete02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";

import React, { type FormEvent } from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useToolbar } from "./toolbar-provider";
import { getUrlFromString } from "@/lib/tiptap-utils";
import { useTranslations } from "next-intl";

const LinkToolbar = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, ...props }, ref) => {
    const t = useTranslations("RichTextToolbar.link");
    const { editor } = useToolbar();
    const [link, setLink] = React.useState("");

    const handleSubmit = (e: FormEvent) => {
      e.preventDefault();
      const url = getUrlFromString(link);
      // url && editor?.chain().focus()?.setLink?.({ href: url }).run();
    };

    React.useEffect(() => {
      setLink(editor?.getAttributes("link").href ?? "");
    }, [editor]);

    return (
      <Popover>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger
              // disabled={!editor?.can().chain().setLink({ href: "" }).run()}
              asChild
            >
              <Button
                variant="ghost"
                size="sm"
                type="button"
                className={cn(
                  "w-max font-normal",
                  editor?.isActive("link") && "bg-accent",
                  className,
                )}
                ref={ref}
                {...props}
              >
                <p className="mr-2 text-base">↗</p>
                <p className={"underline decoration-gray-7 underline-offset-4"}>
                  {t("button")}
                </p>
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>
            <span>{t("tooltip")}</span>
          </TooltipContent>
        </Tooltip>

        <PopoverContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
          }}
          asChild
          className="relative px-3 py-3"
        >
          <div className="relative">
            <PopoverClose className="absolute right-3 top-3">
              <HugeIcon icon={Cancel01Icon} className="h-4 w-4" />
            </PopoverClose>
            <form onSubmit={handleSubmit}>
              <Label>{t("formTitle")}</Label>
              <p className="text-sm text-muted-foreground">
                {t("formDescription")}
              </p>
              <div className="mt-3 flex flex-col items-end justify-end gap-3">
                <Input
                  value={link}
                  onChange={(e) => {
                    setLink(e.target.value);
                  }}
                  className="w-full"
                  placeholder={t("placeholder")}
                />
                <div className="flex items-center gap-3">
                  {editor?.getAttributes("link").href && (
                    <Button
                      type="reset"
                      size="sm"
                      className="text-muted-foreground"
                      variant="ghost"
                      onClick={() => {
                        //editor?.chain().focus().unsetLink().run();
                        setLink("");
                      }}
                    >
                      <HugeIcon icon={Delete02Icon} className="mr-2 h-4 w-4" />
                      {t("remove")}
                    </Button>
                  )}
                  <Button size="sm">
                    {editor?.getAttributes("link").href
                      ? t("update")
                      : t("confirm")}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </PopoverContent>
      </Popover>
    );
  },
);

LinkToolbar.displayName = "LinkToolbar";

export { LinkToolbar };
