interface Props {
  label: string
  help: string
  as?: 'label' | 'h3' | 'h4' | 'span'
  className?: string
  htmlFor?: string
}

/** Label/heading with hover info box. */
export default function FieldHelpLabel({
  label,
  help,
  as = 'label',
  className,
  htmlFor,
}: Props) {
  const tip = (
    <span className="help-label-mark" aria-label={help} tabIndex={0}>
      ?
      <span className="help-label-tip" role="tooltip">
        {help}
      </span>
    </span>
  )
  const cls = `help-label${className ? ` ${className}` : ''}`
  if (as === 'h3') {
    return (
      <h3 className={`${cls} panel-title`}>
        <span className="help-label-text">{label}</span>
        {tip}
      </h3>
    )
  }
  if (as === 'h4') {
    return (
      <h4 className={cls}>
        <span className="help-label-text">{label}</span>
        {tip}
      </h4>
    )
  }
  if (as === 'span') {
    return (
      <span className={cls}>
        <span className="help-label-text">{label}</span>
        {tip}
      </span>
    )
  }
  return (
    <label className={cls} htmlFor={htmlFor}>
      <span className="help-label-text">{label}</span>
      {tip}
    </label>
  )
}
