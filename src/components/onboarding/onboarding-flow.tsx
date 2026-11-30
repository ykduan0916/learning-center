"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LearnerProfile } from "@/lib/profile-schema";
import { LearningStory } from "./learning-story";
import {
  industries,
  experiences,
  learningModes,
  experienceLabel,
  learningModeLabel,
} from "./profile-options";

export function OnboardingFlow({
  profile,
  update,
  onFinish,
  finishing,
  blocked,
  status,
  feedback,
  onExit,
}: {
  profile: LearnerProfile;
  update: (patch: Partial<LearnerProfile>) => void;
  onFinish: () => void;
  finishing: boolean;
  blocked: boolean;
  status: ReactNode;
  feedback: ReactNode;
  onExit: () => void;
}) {
  const [step, setStep] = useState(
    profile.onboardingCompleted ? 0 : profile.onboardingStep,
  );
  const [customOpen, setCustomOpen] = useState(Boolean(profile.learningIntent));
  const question = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const purposeInputRef = useRef<HTMLInputElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (
      backgroundInputRef.current &&
      backgroundInputRef.current.value !== profile.background
    ) {
      update({ background: backgroundInputRef.current.value });
    }
    if (
      purposeInputRef.current &&
      purposeInputRef.current.value !== profile.learningIntent
    ) {
      update({
        learningIntent: purposeInputRef.current.value,
        learningMode: null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (profile.learningIntent) setCustomOpen(true);
  }, [profile.learningIntent]);
  useEffect(() => {
    if (!profile.onboardingCompleted) setStep(profile.onboardingStep);
  }, [profile.onboardingStep, profile.onboardingCompleted]);
  useEffect(() => {
    if (previousStep.current === step) return;
    const backwards = step < previousStep.current;
    previousStep.current = step;
    question.current?.focus();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = content.current?.animate(
      [
        { opacity: 0, transform: `translateX(${backwards ? -14 : 14}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 230, easing: "cubic-bezier(.2,.7,.3,1)" },
    );
    return () => animation?.cancel();
  }, [step]);
  function go(next: number, patch: Partial<LearnerProfile> = {}) {
    setStep(next);
    update({
      ...patch,
      ...(!profile.onboardingCompleted ? { onboardingStep: next } : {}),
    });
  }
  function skip() {
    go(
      step + 1,
      step === 0
        ? { background: "" }
        : step === 1
          ? { workExperience: null }
          : { learningMode: null, learningIntent: "" },
    );
  }
  const titles = [
    "你目前主要从事什么？",
    "目前工作多久了？",
    "你想怎样用这里？",
    "不用全部想好，也可以开始。",
  ];
  return (
    <main id="main" className="stage onboarding-stage">
      <LearningStory />
      <section className="panel" aria-label="了解你的起点">
        <div className="panel-top">
          <div
            className="progress"
            aria-label={step === 3 ? "核对起点" : `第 ${step + 1} 步，共 3 步`}
          >
            {[0, 1, 2].map((index) => (
              <span
                key={index}
                className={
                  index === step ? "current" : index < step ? "done" : ""
                }
              />
            ))}
          </div>
          {step < 3 ? (
            <button className="skip" onClick={skip}>
              稍后再说
            </button>
          ) : (
            <span className="step-caption">最后核对一下</span>
          )}
        </div>
        {feedback}
        <div className="panel-content" ref={content}>
          <h1 className="question" tabIndex={-1} ref={question}>
            {titles[step]}
          </h1>
          {step === 0 && (
            <>
              <div className="searchbox">
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  strokeWidth="1.4"
                  aria-hidden="true"
                >
                  <circle cx="8" cy="8" r="5.5" />
                  <path d="m12 12 5 5" />
                </svg>
                <input
                  ref={backgroundInputRef}
                  name="background"
                  aria-label="输入行业或工作内容"
                  autoComplete="off"
                  placeholder="例如：医疗、物流、自由职业…"
                  maxLength={1000}
                  value={profile.background}
                  onChange={(e) => update({ background: e.target.value })}
                />
              </div>
              <div
                className="industry-grid"
                role="group"
                aria-label="行业快捷选择"
              >
                {industries.map(([name, icon]) => (
                  <button
                    className="industry"
                    key={name}
                    aria-pressed={profile.background === name}
                    onClick={() => update({ background: name })}
                  >
                    <span className="icon" aria-hidden="true">
                      {icon}
                    </span>
                    {name}
                    <span className="check" aria-hidden="true">
                      ✓
                    </span>
                  </button>
                ))}
              </div>
              <div className="alternative">
                <button
                  aria-pressed={profile.background === "暂不工作"}
                  onClick={() => update({ background: "暂不工作" })}
                >
                  暂不工作
                </button>
                <span aria-hidden="true">/</span>
                <button onClick={skip}>不想填写</button>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <div className="years" role="group" aria-label="工作年限">
                {experiences.map(([value, label, unit]) => (
                  <button
                    className="year"
                    key={value ?? "unknown"}
                    aria-pressed={profile.workExperience === value}
                    onClick={() => update({ workExperience: value })}
                  >
                    <strong>{label}</strong>
                    <small>{unit}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <div className="mode-list" role="group" aria-label="使用方式">
                {learningModes.map(([value, title, , path]) => (
                  <button
                    className="mode"
                    key={value}
                    aria-pressed={
                      profile.learningMode === value && !profile.learningIntent
                    }
                    onClick={() =>
                      update({ learningMode: value, learningIntent: "" })
                    }
                  >
                    <svg
                      viewBox="0 0 40 40"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      aria-hidden="true"
                    >
                      <path d={path} />
                    </svg>
                    <span>
                      <strong>{title}</strong>
                    </span>
                  </button>
                ))}
              </div>
              <details
                className="custom-purpose"
                open={customOpen}
                onToggle={(e) => setCustomOpen(e.currentTarget.open)}
              >
                <summary>都不太符合？说说自己的想法</summary>
                <input
                  ref={purposeInputRef}
                  name="purpose"
                  aria-label="自己的使用目的"
                  autoComplete="off"
                  placeholder="例如：先看看自己适合学什么…"
                  maxLength={1000}
                  value={profile.learningIntent}
                  onChange={(e) =>
                    update({
                      learningIntent: e.target.value,
                      learningMode: null,
                    })
                  }
                />
              </details>
            </>
          )}
          {step === 3 && (
            <>
              <dl className="summary-list">
                <div>
                  <dt>目前从事</dt>
                  <dd>{profile.background || "未填写"}</dd>
                </div>
                <div>
                  <dt>工作年限</dt>
                  <dd>{experienceLabel(profile)}</dd>
                </div>
                <div>
                  <dt>使用方式</dt>
                  <dd>{learningModeLabel(profile)}</dd>
                </div>
              </dl>
            </>
          )}
        </div>
        <div className="panel-bottom">
          <div className="answer">
            {step === 0 ? (
              profile.background ? (
                <>
                  已选：<strong>{profile.background}</strong>
                </>
              ) : (
                "也可以直接输入自己的行业"
              )
            ) : step === 1 ? (
              `工作经历：${experienceLabel(profile)}`
            ) : step === 2 ? (
              learningModeLabel(profile)
            ) : (
              "信息随时可以修改"
            )}
          </div>
          <div className="navigation">
            {step > 0 && (
              <button
                className="back"
                aria-label="返回上一步"
                disabled={finishing && !blocked}
                onClick={() => go(step - 1)}
              >
                ←
              </button>
            )}
            <button
              className="next"
              disabled={finishing && !blocked}
              onClick={() => (step < 3 ? go(step + 1) : onFinish())}
            >
              {step === 3
                ? finishing && !blocked
                  ? "正在保存…"
                  : "保存我的起点"
                : step === 2
                  ? "核对我的起点"
                  : "继续"}
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
        <div className="flow-save">
          {status}
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            {step < 3 && (
              <button
                type="button"
                className="text-button"
                data-testid="onboarding-quick-skip"
                disabled={finishing && !blocked}
                onClick={onFinish}
              >
                先直接看课，以后再填
              </button>
            )}
            <button type="button" className="text-button" onClick={onExit}>
              退出账号
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
