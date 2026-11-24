"use client";
import type { ReactNode } from "react";
import { AuthForm } from "../auth-form";
import type { useLearningWrite } from "./use-learning-write";
export function LearningHeader() {
  return null;
}
export function LearningCrumb({ label }: { label?: string }) {
  return label ? (
    <p className="learn-crumb">
      <a href="/learn">学习记录</a>
      <span aria-hidden="true">/</span>
      {label}
    </p>
  ) : null;
}
export function WriteFeedback({
  write,
  children,
}: {
  write: ReturnType<typeof useLearningWrite>;
  children?: ReactNode;
}) {
  return (
    <>
      {write.error && (
        <div className="learn-error" role="alert">
          <p>{write.error}</p>
          <div className="learn-actions">
            {write.pending && (
              <button
                type="button"
                disabled={write.busy}
                onClick={() => void write.retry()}
              >
                重试原请求
              </button>
            )}
            {children}
          </div>
        </div>
      )}
      {write.expired && <AuthForm onSuccess={() => void write.resume()} />}
    </>
  );
}
export function TextAnswer({
  id,
  label,
  value,
  onChange,
  rows = 4,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  disabled?: boolean;
}) {
  return (
    <label className="learn-field" htmlFor={id}>
      <span>{label}</span>
      <textarea
        id={id}
        name={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        maxLength={10000}
        autoComplete="off"
        disabled={disabled}
      />
    </label>
  );
}
export const formatTime = (s: string) =>
  new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Shanghai",
  }).format(new Date(s));
