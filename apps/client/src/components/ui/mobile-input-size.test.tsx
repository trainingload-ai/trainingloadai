import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Input } from "./input";
import { Textarea } from "./textarea";
import { InputGroupInput, InputGroupTextarea } from "./input-group";
import { PasswordInput } from "./password-input";

it("keeps mobile editing at 1rem and reserves denser input variants for desktop", () => {
  const { container } = render(
    <>
      <Input size="xs" />
      <Input size="sm" />
      <Input />
      <Input size="lg" />
      <Textarea />
      <InputGroupInput />
      <InputGroupTextarea />
      <PasswordInput />
    </>,
  );
  const fields = container.querySelectorAll("input,textarea");
  expect(fields).toHaveLength(8);
  fields.forEach((field, i) => {
    expect(field).toHaveClass("text-base", i === 0 ? "pc:text-caption" : "pc:text-body");
  });
});
