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
        let line=chord(points,start:start,end:end,length:length,width:width,held:held)
        if held {return line}
        if let (a,b)=line,a.y==b.y {return line}
        guard let row=quickRow(points,start:start,end:end,width:width) else {return line}
        return (CGPoint(x:start.x,y:row),CGPoint(x:end.x,y:row))
    }

    // Only recover a long, single row missed by the chord test. Use paper
    // distance along the text so a cluster of samples at lift has one vote.
    private static func quickRow(_ points:[CGPoint],start:CGPoint,end:CGPoint,width:CGFloat)->CGFloat? {
        let span=abs(end.x-start.x),dy=end.y-start.y
        guard span>=80,points.count>=5,abs(dy)<=min(12,width*0.75,span*0.10) else {return nil}
        let flick=abs(dy)>4
        let direction:CGFloat=end.x>start.x ? 1 : -1
        let step=span/8
        var rows:[CGFloat]=[0]
        var last:CGFloat=0,height:CGFloat=0,variation:CGFloat=0,low:CGFloat=0,high:CGFloat=0
        var up:CGFloat=0,down:CGFloat=0,lifting=false
        for p in points {
            let x=(p.x-start.x)*direction,y=p.y-start.y
            guard x>=last,x<=span,y.isFinite else {return nil}
            // Allow half a point of jitter over a run, not per sample.
            let advance=(x-last)*(flick ? 1.25:0.45)
            up=max(0,up+(height-y)-advance)
            down=max(0,down+(y-height)-advance)
            guard max(up,down)<=0.5 else {return nil}
            if flick {
                // Require a sampled lift after the flat body, not a lone outlier.
                if x<=7*step {guard abs(y)<=3 else {return nil}}
                else if (0.2...0.8).contains(y/dy) {lifting=true}
            }
            low=min(low,y);high=max(high,y);variation+=abs(y-height)
            while x>last && rows.count<8 {
                let at=CGFloat(rows.count)*step
                if at>x {break}
                rows.append(height+(y-height)*((at-last)/(x-last)))
            }
            last=x;height=y
        }
        guard rows.count==8,high-low<=min(width,16,span*0.10) else {return nil}
        if flick {
            guard lifting,abs(rows[7])<=3,variation<=abs(dy)+5 else {return nil}
            return start.y+rows.reduce(0,+)/8
        }
        // A broad bow spans the phrase. A V, a step or a second hump
        // concentrates its turn or consumes extra vertical travel.
        let bend=rows[4]-dy/2
        guard abs(bend)>=4,variation<=2*abs(bend)+3 else {return nil}
        rows.append(dy)
        var previous:CGFloat=0
        for i in 1...7 {
            // A corner between sample positions splits its turn across both.
            let turn=abs(rows[i-1]+rows[i+1]-2*rows[i])
            guard turn<=abs(bend)*0.30,previous+turn<=abs(bend)*0.40 else {return nil}
            previous=turn
        }
        return start.y+(low+high)/2
    }

    private static func chord(_ points:[CGPoint],start:CGPoint,end:CGPoint,length:CGFloat,width:CGFloat,held:Bool)->(CGPoint,CGPoint)? {
        let dx=end.x-start.x,dy=end.y-start.y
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
