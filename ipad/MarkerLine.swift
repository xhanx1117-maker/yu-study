import Foundation

// All distances here are in unscaled page points. A wider nib may hide
// slightly more wobble, but must never make a check or a bend a straight line.
enum MarkerLine {
    static func endpoints(_ points:[CGPoint],width:CGFloat,zoom:CGFloat,held:Bool)->(CGPoint,CGPoint)? {
        guard width.isFinite,width>0,zoom.isFinite,zoom>0,
              (2...4096).contains(points.count),let start=points.first,let end=points.last else {return nil}
        let dx=end.x-start.x,dy=end.y-start.y
        let length=hypot(dx,dy)
        guard length.isFinite,length>=max(16,min(24,width*0.95)),length*zoom>=16 else {return nil}
        let c=dx/length,s=dy/length
        let allowance=min(length*0.115,13,max(4,width*0.44+length*0.024))
        let back=min(2.2,length*0.035)

        // Project onto the chord. Sample by distance, not by time or pressure.
        // A dense cluster near lift must not pull the whole highlight off its row.
        let step=length/16
        var samples:[CGFloat]=[0]
        var previous=start,travel:CGFloat=0,front:CGFloat=0,offset:CGFloat=0
        var low=start.y,high=start.y
        for p in points {
            let x=p.x-start.x,y=p.y-start.y
            let u=c*x+s*y,v=c*y-s*x
            travel+=hypot(p.x-previous.x,p.y-previous.y)
            guard u>=front-back,u<=length+back,abs(v)<=allowance,travel<=length*1.20 else {return nil}
            low=min(low,p.y)
            high=max(high,p.y)
            previous=p
            if u<=front {continue}
            while samples.count<16 {
                let at=CGFloat(samples.count)*step
                if at>u {break}
                samples.append(offset+(v-offset)*((at-front)/(u-front)))
            }
            front=u
            offset=v
        }
        guard samples.count==16 else {return nil}
        samples.append(0)

        // Reject direction changes even on a very thick marker. Allow a
        // short flick at lift, but not a corner, zigzag or a second pass.
        var variation:CGFloat=0
        for i in 1...16 {
            variation+=abs(samples[i]-samples[i-1])
            if i>=2 && i<=14 {
                let turn=samples[i-2]+samples[i+2]-2*samples[i]
                if abs(turn)>max(2.5,step*0.80) {return nil}
            }
        }
        guard variation<=min(length*0.245,allowance*3.1) else {return nil}
        if held {return (start,end)}

        // Compare the interior thirds. End flicks and a shallow bow can
        // disagree with the intended direction. Level only a single row,
        // centring it over the body instead of anchoring to either extreme.
        func row(_ i:Int)->CGFloat {start.y+s*step*CGFloat(i)+c*samples[i]}
        var middle:CGFloat=0,rise:CGFloat=0
        for i in 2...14 {middle+=row(i)}
        for i in 2...5 {rise+=row(i+9)-row(i)}
        middle/=13
        rise*=4.0/9.0
        let shift=min(12,max(5,width*0.52+length*0.019))
        if abs(dy)<=abs(dx)*0.16,abs(rise)<=min(abs(dx)*0.072,shift*1.6),
           max(high-middle,middle-low)<=shift {
            return (CGPoint(x:start.x,y:middle),CGPoint(x:end.x,y:middle))
        }
        return (start,end)
    }
}
